import "server-only";
import { prisma } from "@repo/db";
import { getTemplateDefinition, renderTemplate, sampleVars, templateVariables, TEMPLATES } from "@repo/email";
import { loadTemplate, queueCustomEmail } from "@repo/email/server";
import { z } from "zod";
import { deliverAfterResponse, firstNameOf, siteUrl, unsubscribeLink } from "./send";

// Organizer tools for email (/emails): the outbox, and editing the templates.

export const templateSchema = z.object({
  subject: z.string().trim().min(3, "Write a subject.").max(200, "Keep the subject under 200 characters."),
  body: z.string().trim().min(10, "Write the email.").max(20_000, "The email is too long."),
  enabled: z.boolean(),
});

/** Every template with whether organizers changed or switched it off. */
export async function listTemplates() {
  const custom = await prisma.emailTemplate.findMany({
    select: { key: true, enabled: true, updatedAt: true, updatedBy: { select: { name: true } } },
  });
  const byKey = new Map(custom.map((row) => [row.key, row]));
  return TEMPLATES.map((definition) => ({
    definition,
    custom: byKey.get(definition.key) ?? null,
  }));
}

/** Variables the text uses that the template doesn't provide (shown as warnings). */
export function unknownVariables(key: string, source: { subject: string; body: string }) {
  const definition = getTemplateDefinition(key);
  if (!definition) return [];
  const known = new Set(definition.variables.map((variable) => variable.name));
  return templateVariables(source).filter((name) => !known.has(name));
}

/** The template rendered with its sample values, as the editor's preview. */
export function previewTemplate(key: string, source: { subject: string; body: string }) {
  const definition = getTemplateDefinition(key);
  if (!definition) return null;
  return renderTemplate(source, sampleVars(definition), {
    unsubscribeUrl: definition.kind === "BULK" ? `${siteUrl()}/unsubscribe` : null,
  });
}

export async function saveTemplate(
  admin: { id: string },
  key: string,
  input: { subject: string; body: string; enabled: boolean },
) {
  if (!getTemplateDefinition(key)) return "Unknown template.";
  await prisma.emailTemplate.upsert({
    where: { key },
    create: { key, ...input, updatedById: admin.id },
    update: { ...input, updatedById: admin.id },
  });
  return null;
}

export async function resetTemplate(key: string) {
  await prisma.emailTemplate.deleteMany({ where: { key } });
}

/** Sends the template, as currently typed in the editor, with sample values to the organizer. */
export async function sendTemplateTest(
  admin: { id: string; name: string; email: string },
  key: string,
  source: { subject: string; body: string },
) {
  const definition = getTemplateDefinition(key);
  if (!definition) return null;
  const emailId = await queueCustomEmail(prisma, {
    source: { subject: `[Test] ${source.subject}`, body: source.body },
    vars: { ...sampleVars(definition), firstName: firstNameOf(admin.name), siteUrl: siteUrl() },
    toEmail: admin.email,
    toUserId: admin.id,
    category: "template-test",
    templateKey: key,
    kind: "TRANSACTIONAL",
    unsubscribeUrl: definition.kind === "BULK" ? unsubscribeLink(admin.email) : null,
  });
  deliverAfterResponse([emailId]);
  return admin.email;
}

export { loadTemplate };

// ---------------------------------------------------------------------------
// Outbox
// ---------------------------------------------------------------------------

export const OUTBOX_STATUSES = ["PENDING", "SENDING", "SENT", "FAILED", "CANCELLED"] as const;
export type OutboxStatus = (typeof OUTBOX_STATUSES)[number];

export async function outboxStats() {
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000);
  const [sentToday, byStatus] = await Promise.all([
    prisma.emailOutbox.count({ where: { status: "SENT", sentAt: { gte: dayAgo } } }),
    prisma.emailOutbox.groupBy({ by: ["status"], _count: { _all: true } }),
  ]);
  const count = (status: OutboxStatus) => byStatus.find((row) => row.status === status)?._count._all ?? 0;
  return {
    sentToday,
    dailyLimit: Math.max(1, Number(process.env.EMAIL_DAILY_LIMIT) || 100),
    configured: Boolean(process.env.RESEND_API_KEY),
    pending: count("PENDING"),
    sending: count("SENDING"),
    sent: count("SENT"),
    failed: count("FAILED"),
    cancelled: count("CANCELLED"),
  };
}

/** Puts a failed or cancelled email back in the queue (or a pending one to the front) and sends it. */
export async function retryEmail(id: string) {
  const { count } = await prisma.emailOutbox.updateMany({
    where: { id, status: { in: ["PENDING", "FAILED", "CANCELLED"] } },
    data: { status: "PENDING", attempts: 0, nextAttemptAt: new Date(), lastError: null },
  });
  if (count === 0) return "Only pending, failed or cancelled emails can be retried.";
  deliverAfterResponse([id]);
  return null;
}

export async function cancelEmail(id: string) {
  const { count } = await prisma.emailOutbox.updateMany({
    where: { id, status: "PENDING" },
    data: { status: "CANCELLED", lastError: "Cancelled by an organizer" },
  });
  return count === 1 ? null : "Only pending emails can be cancelled.";
}
