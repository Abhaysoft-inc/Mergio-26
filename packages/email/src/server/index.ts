import { prisma, type Prisma } from "@repo/db";
import { renderTemplate, type RenderOptions, type TemplateSource, type TemplateVars } from "../render";
import { getTemplateDefinition } from "../templates";
import { retryDelayMinutes } from "../unsubscribe";

// The email outbox. Emails are written in the same transaction as the change they report (so one
// is never lost or sent for a change that rolled back), then sent through Resend's HTTP API: right
// after the response by the web app, and retried by the backend worker until they are sent, fail
// for good, or expire.

type Db = Prisma.TransactionClient | typeof prisma;

export const MAX_ATTEMPTS = 5;
/** Unsent emails older than this are cancelled instead of sent late. */
export const EXPIRE_AFTER_DAYS = 7;
/** How long one sender holds an email it is sending, so no other sender sends it too. */
const LEASE_MINUTES = 5;

/** The template as organizers last saved it, or the default. */
export async function loadTemplate(db: Db, key: string) {
  const definition = getTemplateDefinition(key);
  if (!definition) throw new Error(`Unknown email template "${key}"`);
  const custom = await db.emailTemplate.findUnique({ where: { key } });
  return {
    definition,
    subject: custom?.subject ?? definition.subject,
    body: custom?.body ?? definition.body,
    enabled: custom?.enabled ?? true,
    customized: Boolean(custom),
  };
}

export type QueueTemplateInput = {
  key: string;
  toEmail: string;
  toUserId?: string | null;
  vars: TemplateVars;
  /** Required for BULK templates: the signed unsubscribe link for this address. */
  unsubscribeUrl?: string | null;
  footerNote?: string | null;
  announcementId?: string | null;
  invitationId?: string | null;
};

/**
 * Renders a template and writes it to the outbox. Returns the outbox id, or null when the template
 * is switched off or (for BULK email) the address unsubscribed.
 */
export async function queueTemplateEmail(db: Db, input: QueueTemplateInput) {
  const template = await loadTemplate(db, input.key);
  if (!template.enabled) return null;
  const toEmail = input.toEmail.trim().toLowerCase();
  const bulk = template.definition.kind === "BULK";
  if (bulk && (await isSuppressed(db, toEmail))) return null;

  const options: RenderOptions = {
    unsubscribeUrl: bulk ? input.unsubscribeUrl : null,
    footerNote: input.footerNote,
  };
  const rendered = renderTemplate(template, input.vars, options);
  const row = await db.emailOutbox.create({
    data: {
      toEmail,
      toUserId: input.toUserId ?? null,
      category: template.definition.category,
      templateKey: template.definition.key,
      kind: template.definition.kind,
      unsubscribeUrl: options.unsubscribeUrl ?? null,
      announcementId: input.announcementId ?? null,
      invitationId: input.invitationId ?? null,
      ...rendered,
    },
    select: { id: true },
  });
  return row.id;
}

/**
 * Queues an email written on the spot rather than from a stored template: announcements, and test
 * sends of a template being edited. Same markup and layout as templates.
 */
export async function queueCustomEmail(
  db: Db,
  input: {
    source: TemplateSource;
    vars: TemplateVars;
    toEmail: string;
    toUserId?: string | null;
    category: string;
    kind: "TRANSACTIONAL" | "BULK";
    templateKey?: string | null;
    unsubscribeUrl?: string | null;
    footerNote?: string | null;
    announcementId?: string | null;
  },
) {
  const toEmail = input.toEmail.trim().toLowerCase();
  const bulk = input.kind === "BULK";
  if (bulk && (await isSuppressed(db, toEmail))) return null;
  const unsubscribe = bulk ? (input.unsubscribeUrl ?? null) : null;
  const rendered = renderTemplate(input.source, input.vars, {
    unsubscribeUrl: unsubscribe,
    footerNote: input.footerNote,
  });
  const row = await db.emailOutbox.create({
    data: {
      toEmail,
      toUserId: input.toUserId ?? null,
      category: input.category,
      templateKey: input.templateKey ?? null,
      kind: input.kind,
      unsubscribeUrl: unsubscribe,
      announcementId: input.announcementId ?? null,
      ...rendered,
    },
    select: { id: true },
  });
  return row.id;
}

export async function isSuppressed(db: Db, email: string) {
  const row = await db.emailSuppression.findUnique({ where: { email: email.trim().toLowerCase() } });
  return Boolean(row);
}

// ---------------------------------------------------------------------------
// Delivery
// ---------------------------------------------------------------------------

export type SendResult = "sent" | "retry" | "failed" | "skipped";

const config = () => ({
  apiKey: process.env.RESEND_API_KEY ?? "",
  from: process.env.EMAIL_FROM || "Mergio <noreply@mergio.in>",
  dailyLimit: Math.max(1, Number(process.env.EMAIL_DAILY_LIMIT) || 100),
});

export const emailConfigured = () => Boolean(config().apiKey);

/** Emails sent in the last 24 hours, against Resend's daily allowance. */
export async function sentInLastDay() {
  return prisma.emailOutbox.count({
    where: { status: "SENT", sentAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) } },
  });
}

/**
 * Takes one due email for this sender: moves its next attempt into the future, so a second sender
 * (the web app and the worker can both try) skips it. Returns false if someone else has it.
 */
async function claim(id: string) {
  const now = new Date();
  const { count } = await prisma.emailOutbox.updateMany({
    where: { id, status: "PENDING", nextAttemptAt: { lte: now } },
    data: { nextAttemptAt: new Date(now.getTime() + LEASE_MINUTES * 60_000) },
  });
  return count === 1;
}

/** Sends one PENDING email if it is due and not taken. Never throws. */
export async function sendEmail(id: string): Promise<SendResult> {
  const { apiKey, from } = config();
  if (!apiKey) return "skipped";
  if (!(await claim(id))) return "skipped";
  const row = await prisma.emailOutbox.findUnique({ where: { id } });
  if (!row) return "skipped";

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        // Resend never delivers the same outbox row twice, even if a retry overlaps.
        "Idempotency-Key": row.id,
      },
      body: JSON.stringify({
        from,
        to: [row.toEmail],
        subject: row.subject,
        text: row.text,
        html: row.html,
        ...(row.unsubscribeUrl
          ? {
              headers: {
                "List-Unsubscribe": `<${row.unsubscribeUrl.replace("/unsubscribe?", "/api/v1/email/unsubscribe?")}>`,
                "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
              },
            }
          : {}),
      }),
    });
    if (response.ok) {
      await prisma.emailOutbox.update({
        where: { id },
        data: { status: "SENT", sentAt: new Date(), attempts: { increment: 1 }, lastError: null },
      });
      return "sent";
    }
    const detail = `Resend answered ${response.status}: ${(await response.text()).slice(0, 300)}`;
    // 4xx other than rate limiting means the email itself is wrong (bad address, unverified
    // sender): retrying won't help.
    const permanent = response.status >= 400 && response.status < 500 && response.status !== 429;
    return recordFailure(row.id, row.attempts, detail, permanent);
  } catch (error) {
    return recordFailure(row.id, row.attempts, error instanceof Error ? error.message : String(error), false);
  }
}

async function recordFailure(id: string, attempts: number, message: string, permanent: boolean) {
  const tries = attempts + 1;
  const giveUp = permanent || tries >= MAX_ATTEMPTS;
  console.error(`[email] outbox ${id} failed (try ${tries}): ${message}`);
  await prisma.emailOutbox.update({
    where: { id },
    data: {
      attempts: tries,
      lastError: message,
      status: giveUp ? "FAILED" : "PENDING",
      nextAttemptAt: new Date(Date.now() + retryDelayMinutes(tries) * 60_000),
    },
  });
  return giveUp ? "failed" : "retry";
}

/** Sends these emails now (the web app, right after the change that queued them). */
export async function sendEmails(ids: (string | null | undefined)[]) {
  for (const id of ids) if (id) await sendEmail(id);
}

/**
 * One pass of the backend's email loop: cancels expired emails, then sends due ones, transactional
 * first, within the daily allowance. Returns how many it sent.
 */
export async function deliverDueEmails({ batch = 20, pauseMs = 600 } = {}) {
  const now = new Date();
  await prisma.emailOutbox.updateMany({
    where: { status: "PENDING", createdAt: { lt: new Date(now.getTime() - EXPIRE_AFTER_DAYS * 24 * 60 * 60 * 1000) } },
    data: { status: "CANCELLED", lastError: `Not sent within ${EXPIRE_AFTER_DAYS} days` },
  });
  if (!emailConfigured()) return 0;

  const room = config().dailyLimit - (await sentInLastDay());
  if (room <= 0) return 0;
  const due = await prisma.emailOutbox.findMany({
    where: { status: "PENDING", nextAttemptAt: { lte: now } },
    // TRANSACTIONAL sorts before BULK.
    orderBy: [{ kind: "asc" }, { createdAt: "asc" }],
    take: Math.min(batch, room),
    select: { id: true },
  });
  let sent = 0;
  for (const { id } of due) {
    if ((await sendEmail(id)) === "sent") sent += 1;
    // Resend allows a few requests a second; stay well under it.
    await new Promise((resolve) => setTimeout(resolve, pauseMs));
  }
  return sent;
}
