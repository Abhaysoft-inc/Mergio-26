"use server";

import { prisma, type AnnouncementAudience } from "@repo/db";
import { renderTemplate } from "@repo/email";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { announcementSchema, countRecipients, sendAnnouncement, sendAnnouncementTest } from "@/lib/emails/announcements";
import {
  createSuperAdminFeedAnnouncement,
  deleteSuperAdminFeedAnnouncement,
  updateSuperAdminFeedAnnouncement,
  type AdminAnnouncementItem,
  type FeedAnnouncementsAdminDb,
} from "@/lib/emails/feed-announcements";
import { writeAuditLog } from "@/lib/audit";
import { requireAdmin } from "@/lib/dal";
import { deliverAfterResponse, siteUrl } from "@/lib/emails/send";
import {
  cancelEmail,
  previewTemplate,
  resetTemplate,
  retryEmail,
  saveTemplate,
  sendTemplateTest,
  templateSchema,
  unknownVariables,
} from "@/lib/emails/admin";
import { inviteMaintainers, parseInviteLines, remindInvitation, revokeInvitation } from "@/lib/emails/invitations";

export type FormState = { error?: string; done?: string };

/** Every organizer write here leaves a row in the audit trail, like the rest of the console. */
const audit = (actorId: string, action: string, entity: string, entityId: string, after?: unknown) =>
  writeAuditLog({ actorId, action, entity, entityId, after });

const firstIssue = (error: { issues: { message: string }[] }) => error.issues[0]?.message ?? "Check the form.";

// ------------------------------------------------------------------- outbox

export async function retryEmailAction(id: string): Promise<FormState> {
  const admin = await requireAdmin();
  const error = await retryEmail(id);
  if (!error) await audit(admin.id, "RETRY_EMAIL", "EmailOutbox", id);
  revalidatePath("/emails", "layout");
  return error ? { error } : { done: "Queued again." };
}

export async function cancelEmailAction(id: string): Promise<FormState> {
  const admin = await requireAdmin();
  const error = await cancelEmail(id);
  if (!error) await audit(admin.id, "CANCEL_EMAIL", "EmailOutbox", id);
  revalidatePath("/emails", "layout");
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
  await audit(admin.id, "UPDATE_EMAIL_TEMPLATE", "EmailTemplate", key, parsed.data);
  revalidatePath("/emails/templates", "layout");
  return { done: "Saved. New emails use this version." };
}

export async function resetTemplateAction(key: string): Promise<FormState> {
  const admin = await requireAdmin();
  await resetTemplate(key);
  await audit(admin.id, "RESET_EMAIL_TEMPLATE", "EmailTemplate", key);
  revalidatePath("/emails/templates", "layout");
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
      kind: "EMAIL_CAMPAIGN",
      subject: "",
      body: "Hi {{firstName}},\n\n\n\nThe Mergio team",
      audience: "EVERYONE",
      createdById: admin.id,
    },
  });
  redirect(`/emails/announcements/${announcement.id}`);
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
  const { count } = await prisma.announcement.updateMany({
    where: { id, kind: "EMAIL_CAMPAIGN", status: "DRAFT" },
    data: parsed.data,
  });
  if (count === 0) return { error: "Only drafts can be edited." };
  revalidatePath("/emails/announcements", "layout");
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
  const { count } = await prisma.announcement.updateMany({
    where: { id, kind: "EMAIL_CAMPAIGN", status: "DRAFT" },
    data: parsed.data,
  });
  if (count === 0) return { error: "This announcement was already sent." };
  const result = await sendAnnouncement(admin, id);
  revalidatePath("/emails", "layout");
  if ("error" in result) return { error: result.error };
  await audit(admin.id, "SEND_ANNOUNCEMENT", "Announcement", id, { ...parsed.data, queued: result.queued });
  return { done: `Queued for ${result.queued} ${result.queued === 1 ? "person" : "people"}. They go out in batches.` };
}

export async function deleteAnnouncementAction(id: string) {
  await requireAdmin();
  await prisma.announcement.deleteMany({ where: { id, kind: "EMAIL_CAMPAIGN", status: "DRAFT" } });
  redirect("/emails/announcements");
}

// ------------------------------------------------------------ feed announcements

export type FeedAnnouncementActionResult =
  | {
      ok: true;
      announcement: AdminAnnouncementItem;
      notificationCount: number;
      queuedEmailCount: number;
    }
  | { ok: false; error: string };

export async function createFeedAnnouncementAction(
  rawBody: unknown,
): Promise<FeedAnnouncementActionResult> {
  const admin = await requireAdmin();
  const result = await createSuperAdminFeedAnnouncement(
    admin,
    rawBody,
    prisma as unknown as FeedAnnouncementsAdminDb,
  );
  if (!result.ok) return { ok: false, error: result.message };

  deliverAfterResponse(result.emailIds);
  await audit(
    admin.id,
    result.announcement.published ? "PUBLISH_FEED_ANNOUNCEMENT" : "CREATE_FEED_ANNOUNCEMENT",
    "Announcement",
    result.announcement.id,
    {
      title: result.announcement.title,
      audience: result.announcement.audience,
      pinned: result.announcement.pinned,
      sendEmail: result.announcement.sendEmail,
      scheduledAt: result.announcement.scheduledAt,
      notificationCount: result.notificationCount,
      queuedEmailCount: result.emailIds.length,
    },
  );
  revalidatePath("/emails/announcements");
  revalidatePath("/emails", "layout");
  return {
    ok: true,
    announcement: result.announcement,
    notificationCount: result.notificationCount,
    queuedEmailCount: result.emailIds.length,
  };
}

export async function updateFeedAnnouncementAction(
  id: string,
  rawBody: unknown,
): Promise<FeedAnnouncementActionResult> {
  const admin = await requireAdmin();
  const result = await updateSuperAdminFeedAnnouncement(
    admin,
    id,
    rawBody,
    prisma as unknown as FeedAnnouncementsAdminDb,
  );
  if (!result.ok) return { ok: false, error: result.message };

  deliverAfterResponse(result.emailIds);
  await audit(
    admin.id,
    result.notificationCount > 0 || result.emailIds.length > 0
      ? "PUBLISH_FEED_ANNOUNCEMENT"
      : "UPDATE_FEED_ANNOUNCEMENT",
    "Announcement",
    id,
    rawBody,
  );
  revalidatePath("/emails/announcements");
  revalidatePath("/emails", "layout");
  return {
    ok: true,
    announcement: result.announcement,
    notificationCount: result.notificationCount,
    queuedEmailCount: result.emailIds.length,
  };
}

export async function deleteFeedAnnouncementAction(
  id: string,
): Promise<{ ok: true; id: string } | { ok: false; error: string }> {
  const admin = await requireAdmin();
  const result = await deleteSuperAdminFeedAnnouncement(
    admin,
    id,
    prisma as unknown as FeedAnnouncementsAdminDb,
  );
  if (!result.ok) return { ok: false, error: result.message };

  await audit(admin.id, "DELETE_FEED_ANNOUNCEMENT", "Announcement", id);
  revalidatePath("/emails/announcements");
  revalidatePath("/emails", "layout");
  return { ok: true, id: result.id };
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
  if (summary.invited.length) {
    await audit(admin.id, "INVITE_MAINTAINERS", "MaintainerInvitation", summary.invited.join(",").slice(0, 190), {
      invited: summary.invited,
    });
  }
  revalidatePath("/emails", "layout");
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
  revalidatePath("/emails/invitations");
  return error ? { error } : { done: "Reminder sent with a new link." };
}

export async function revokeInvitationAction(id: string): Promise<FormState> {
  const admin = await requireAdmin();
  const error = await revokeInvitation(id);
  if (!error) await audit(admin.id, "REVOKE_INVITATION", "MaintainerInvitation", id);
  revalidatePath("/emails/invitations");
  return error ? { error } : { done: "Revoked: the link no longer works." };
}
