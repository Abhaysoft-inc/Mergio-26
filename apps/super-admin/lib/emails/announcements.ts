import "server-only";
import { prisma, type AnnouncementAudience, type Prisma } from "@repo/db";
import { queueCustomEmail } from "@repo/email/server";
import { z } from "zod";
import { deliverAfterResponse, firstNameOf, siteUrl, unsubscribeLink } from "./send";

// Announcements (/emails/announcements): an email campaign sent to a registered audience.
// Sending writes one outbox row per recipient; the backend worker sends them in batches within
// the daily allowance, important (transactional) emails first. Campaign drafts/sends share the
// unified Announcement table while remaining distinct from public feed announcements (`kind: "FEED"`).

export const AUDIENCES: { value: AnnouncementAudience; label: string; hint: string }[] = [
  { value: "EVERYONE", label: "Everyone registered", hint: "Contributors, maintainers and mentors" },
  { value: "CONTRIBUTORS", label: "Contributors", hint: "Everyone registered as a contributor" },
  { value: "MAINTAINERS", label: "Maintainers", hint: "Registered maintainers (not rejected)" },
  { value: "PROJECT_ADMINS", label: "Project Admins", hint: "Approved project admins / maintainers" },
  { value: "MENTORS", label: "Mentors", hint: "Approved mentors" },
];

export const announcementSchema = z.object({
  subject: z.string().trim().min(3, "Write a subject.").max(150, "Keep the subject under 150 characters."),
  body: z.string().trim().min(10, "Write the message.").max(20_000, "The message is too long."),
  audience: z.enum(["EVERYONE", "CONTRIBUTORS", "MAINTAINERS", "PROJECT_ADMINS", "MENTORS"]),
  optedInOnly: z.boolean(),
});

const FOOTER = "You're receiving this because you registered for Mergio.";

/** Who an announcement goes to: registered, not banned, and (by default) opted in to updates. */
function recipientsWhere(audience: AnnouncementAudience, optedInOnly: boolean): Prisma.UserWhereInput {
  const registration: Prisma.RegistrationWhereInput =
    audience === "CONTRIBUTORS"
      ? { role: "CONTRIBUTOR" }
      : audience === "MAINTAINERS"
        ? { role: "MAINTAINER", status: { not: "REJECTED" } }
        : audience === "PROJECT_ADMINS"
          ? { role: "MAINTAINER", status: "APPROVED" }
          : audience === "MENTORS"
            ? { role: "MENTOR", status: "APPROVED" }
            : { status: { not: "REJECTED" } };
  return {
    bannedAt: null,
    registrations: { some: registration },
    ...(optedInOnly ? { profile: { updatesOptIn: true } } : {}),
  };
}

async function suppressedEmails() {
  const rows = await prisma.emailSuppression.findMany({ select: { email: true } });
  return rows.map((row) => row.email);
}

export async function countRecipients(audience: AnnouncementAudience, optedInOnly: boolean) {
  const suppressed = await suppressedEmails();
  return prisma.user.count({
    where: { ...recipientsWhere(audience, optedInOnly), email: { notIn: suppressed } },
  });
}

/** Sends the announcement as it would look to the organizer themself. */
export async function sendAnnouncementTest(
  admin: { id: string; name: string; email: string },
  draft: { subject: string; body: string },
) {
  const emailId = await queueCustomEmail(prisma, {
    source: { subject: `[Test] ${draft.subject}`, body: draft.body },
    vars: { firstName: firstNameOf(admin.name), siteUrl: siteUrl() },
    toEmail: admin.email,
    toUserId: admin.id,
    category: "announcement-test",
    // A test always reaches the organizer, even if they unsubscribed from announcements.
    kind: "TRANSACTIONAL",
    footerNote: FOOTER,
  });
  if (emailId) deliverAfterResponse([emailId]);
  return admin.email;
}

/**
 * Queues the announcement for every recipient, once: a second click finds it already SENT.
 * Returns how many emails were queued, or an error message.
 */
export async function sendAnnouncement(admin: { id: string }, id: string) {
  const announcement = await prisma.announcement.findUnique({ where: { id } });
  if (!announcement || announcement.kind !== "EMAIL_CAMPAIGN") return { error: "Announcement not found." };
  const sentAt = new Date();
  const { count } = await prisma.announcement.updateMany({
    where: { id, kind: "EMAIL_CAMPAIGN", status: "DRAFT" },
    data: { status: "SENT", sentAt, sentById: admin.id, emailDispatchedAt: sentAt },
  });
  if (count === 0) return { error: "This announcement was already sent." };

  const suppressed = new Set(await suppressedEmails());
  const where = recipientsWhere(announcement.audience, announcement.optedInOnly);
  let queued = 0;
  let cursor: string | undefined;
  // In pages, so a large audience doesn't load everyone at once.
  for (;;) {
    const users = await prisma.user.findMany({
      where,
      select: { id: true, name: true, email: true },
      orderBy: { id: "asc" },
      take: 500,
      ...(cursor ? { skip: 1, cursor: { id: cursor } } : {}),
    });
    if (users.length === 0) break;
    cursor = users[users.length - 1]!.id;
    await prisma.$transaction(async (tx) => {
      for (const user of users) {
        if (suppressed.has(user.email.toLowerCase())) continue;
        const emailId = await queueCustomEmail(tx, {
          source: { subject: announcement.subject, body: announcement.body },
          vars: { firstName: firstNameOf(user.name), siteUrl: siteUrl() },
          toEmail: user.email,
          toUserId: user.id,
          category: "announcement",
          kind: "BULK",
          unsubscribeUrl: unsubscribeLink(user.email),
          footerNote: FOOTER,
          announcementId: announcement.id,
          dedupeKey: `announcement-campaign:${announcement.id}:${user.id}`,
        });
        if (emailId) queued += 1;
      }
    });
  }
  await prisma.announcement.update({ where: { id }, data: { recipientCount: queued } });
  return { queued };
}
