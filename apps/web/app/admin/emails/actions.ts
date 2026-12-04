"use server";

import { prisma, type AnnouncementAudience } from "@repo/db";
import { renderTemplate } from "@repo/email";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { announcementSchema, countRecipients, sendAnnouncement, sendAnnouncementTest } from "@/lib/announcements";
import { requireAdmin } from "@/lib/dal";
import { siteUrl } from "@/lib/email";
import {
  cancelEmail,
  previewTemplate,
  resetTemplate,
  retryEmail,
  saveTemplate,
  sendTemplateTest,
  templateSchema,
  unknownVariables,
} from "@/lib/email-admin";
import { inviteMaintainers, parseInviteLines, remindInvitation, revokeInvitation } from "@/lib/invitations";

export type FormState = { error?: string; done?: string };

const firstIssue = (error: { issues: { message: string }[] }) => error.issues[0]?.message ?? "Check the form.";

// ------------------------------------------------------------------- outbox

export async function retryEmailAction(id: string): Promise<FormState> {
  await requireAdmin();
  const error = await retryEmail(id);
  revalidatePath("/admin/emails", "layout");
  return error ? { error } : { done: "Queued again." };
}

export async function cancelEmailAction(id: string): Promise<FormState> {
  await requireAdmin();
  const error = await cancelEmail(id);
  revalidatePath("/admin/emails", "layout");
  return error ? { error } : { done: "Cancelled." };
}

// ---------------------------------------------------------------- templates

export async function previewTemplateAction(key: string, subject: string, body: string) {
  await requireAdmin();
  return {
    rendered: previewTemplate(key, { subject, body }),
    unknown: unknownVariables(key, { subject, body }),
  };
}

export async function saveTemplateAction(key: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const parsed = templateSchema.safeParse({
    subject: formData.get("subject"),
    body: formData.get("body"),
    enabled: formData.get("enabled") === "on",
  });
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const error = await saveTemplate(admin, key, parsed.data);
  if (error) return { error };
  revalidatePath("/admin/emails/templates", "layout");
  return { done: "Saved. New emails use this version." };
}

export async function resetTemplateAction(key: string): Promise<FormState> {
  await requireAdmin();
  await resetTemplate(key);
  revalidatePath("/admin/emails/templates", "layout");
  return { done: "Back to the default text." };
}

export async function testTemplateAction(key: string, subject: string, body: string): Promise<FormState> {
  const admin = await requireAdmin();
  const to = await sendTemplateTest(admin, key, { subject, body });
  return to ? { done: `Test sent to ${to}.` } : { error: "Unknown template." };
}

// ------------------------------------------------------------ announcements

export async function createAnnouncementAction() {
  const admin = await requireAdmin();
  const announcement = await prisma.announcement.create({
    data: {
      subject: "",
      body: "Hi {{firstName}},\n\n\n\nThe Mergio team",
      audience: "EVERYONE",
      createdById: admin.id,
    },
  });
  redirect(`/admin/emails/announcements/${announcement.id}`);
}

function readAnnouncement(formData: FormData) {
  return announcementSchema.safeParse({
    subject: formData.get("subject"),
    body: formData.get("body"),
    audience: formData.get("audience"),
    optedInOnly: formData.get("optedInOnly") === "on",
  });
}

export async function saveAnnouncementAction(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  await requireAdmin();
  const parsed = readAnnouncement(formData);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { count } = await prisma.announcement.updateMany({ where: { id, status: "DRAFT" }, data: parsed.data });
  if (count === 0) return { error: "Only drafts can be edited." };
  revalidatePath("/admin/emails/announcements", "layout");
  return { done: "Draft saved." };
}

export async function previewAnnouncementAction(subject: string, body: string) {
  await requireAdmin();
  return renderTemplate(
    { subject, body },
    { firstName: "Asha", siteUrl: siteUrl() },
    { unsubscribeUrl: `${siteUrl()}/unsubscribe`, footerNote: "You're receiving this because you registered for Mergio." },
  );
}

export async function recipientCountAction(audience: AnnouncementAudience, optedInOnly: boolean) {
  await requireAdmin();
  return countRecipients(audience, optedInOnly);
}

export async function testAnnouncementAction(subject: string, body: string): Promise<FormState> {
  const admin = await requireAdmin();
  if (!subject.trim() || !body.trim()) return { error: "Write a subject and a message first." };
  const to = await sendAnnouncementTest(admin, { subject, body });
  return { done: `Test sent to ${to}.` };
}

/** Saves the form, then queues it for everyone in the audience. */
export async function sendAnnouncementAction(id: string, _prev: FormState, formData: FormData): Promise<FormState> {
  const admin = await requireAdmin();
  const parsed = readAnnouncement(formData);
  if (!parsed.success) return { error: firstIssue(parsed.error) };
  const { count } = await prisma.announcement.updateMany({ where: { id, status: "DRAFT" }, data: parsed.data });
  if (count === 0) return { error: "This announcement was already sent." };
  const result = await sendAnnouncement(admin, id);
  revalidatePath("/admin/emails", "layout");
  if ("error" in result) return { error: result.error };
  return { done: `Queued for ${result.queued} ${result.queued === 1 ? "person" : "people"}. They go out in batches.` };
}

export async function deleteAnnouncementAction(id: string) {
  await requireAdmin();
  await prisma.announcement.deleteMany({ where: { id, status: "DRAFT" } });
  redirect("/admin/emails/announcements");
}

// -------------------------------------------------------------- invitations

export type InviteState = FormState & { skipped?: { email: string; reason: string }[] };

export async function inviteAction(_prev: InviteState, formData: FormData): Promise<InviteState> {
  const admin = await requireAdmin();
  const { lines, errors } = parseInviteLines(formData.get("people")?.toString() ?? "");
  if (errors.length) return { error: errors.join(" ") };
  if (lines.length === 0) return { error: "Add at least one email address." };
  if (lines.length > 200) return { error: "Invite at most 200 people at a time." };
  const summary = await inviteMaintainers(admin, {
    lines,
    note: formData.get("note")?.toString() ?? null,
  });
  revalidatePath("/admin/emails", "layout");
  return {
    done: summary.invited.length
      ? `Invited ${summary.invited.length} ${summary.invited.length === 1 ? "person" : "people"}.`
      : "Nobody new was invited.",
    skipped: summary.skipped,
  };
}

export async function remindInvitationAction(id: string): Promise<FormState> {
  await requireAdmin();
  const error = await remindInvitation(id);
  revalidatePath("/admin/emails/invitations");
  return error ? { error } : { done: "Reminder sent with a new link." };
}

export async function revokeInvitationAction(id: string): Promise<FormState> {
  await requireAdmin();
  const error = await revokeInvitation(id);
  revalidatePath("/admin/emails/invitations");
  return error ? { error } : { done: "Revoked: the link no longer works." };
}
