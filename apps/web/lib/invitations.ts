import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { prisma } from "@repo/db";
import { z } from "zod";
import { deliverAfterResponse, firstNameOf, queueEmail, siteUrl } from "./email";

// Maintainer invitations (/admin/emails/invitations). An organizer invites someone by email; the
// email's link (/invite/<token>) leads to registration with the maintainer role picked. The
// invitation then follows them: REGISTERED when they register as a maintainer, SUBMITTED and
// APPROVED with their project (see changeProjectStatus).

/** The cookie that carries an invitation through GitHub sign-in to registration. */
export const INVITE_COOKIE = "mergio_invite";

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
const newToken = () => randomBytes(24).toString("base64url");
const inviteUrl = (token: string) => `${siteUrl()}/invite/${token}`;

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());
const repoSchema = z
  .string()
  .trim()
  .regex(/^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/, "Repo must look like https://github.com/owner/name");

export type InviteLine = { email: string; name: string | null; repoUrl: string | null };
export type InviteSummary = {
  invited: string[];
  skipped: { email: string; reason: string }[];
  errors: string[];
};

/**
 * Reads the invite list: one person per line, "email, name, repo" (name and repo optional, in
 * any order after the email).
 */
export function parseInviteLines(text: string): { lines: InviteLine[]; errors: string[] } {
  const lines: InviteLine[] = [];
  const errors: string[] = [];
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line, index) => {
      const [first = "", ...rest] = line.split(/[,;\t]/).map((part) => part.trim()).filter(Boolean);
      const email = emailSchema.safeParse(first);
      if (!email.success) {
        errors.push(`Line ${index + 1}: "${first}" isn't an email address.`);
        return;
      }
      let name: string | null = null;
      let repoUrl: string | null = null;
      for (const part of rest) {
        if (part.startsWith("http")) {
          const repo = repoSchema.safeParse(part);
          if (!repo.success) errors.push(`Line ${index + 1}: ${repo.error.issues[0]?.message}`);
          else repoUrl = repo.data.replace(/\/$/, "");
        } else {
          name = part.slice(0, 100);
        }
      }
      lines.push({ email: email.data, name, repoUrl });
    });
  return { lines, errors };
}

export async function inviteMaintainers(
  admin: { id: string; name: string },
  input: { lines: InviteLine[]; note: string | null },
): Promise<InviteSummary> {
  const summary: InviteSummary = { invited: [], skipped: [], errors: [] };
  const note = input.note?.trim().slice(0, 1000) || null;
  const seen = new Set<string>();
  const emailIds: (string | null)[] = [];

  for (const line of input.lines) {
    if (seen.has(line.email)) continue;
    seen.add(line.email);

    const [open, maintainer, suppressed] = await Promise.all([
      prisma.maintainerInvitation.findFirst({
        where: { email: line.email, status: { not: "REVOKED" } },
        select: { status: true },
      }),
      prisma.registration.findFirst({
        where: { role: "MAINTAINER", user: { email: line.email } },
        select: { id: true },
      }),
      prisma.emailSuppression.findUnique({ where: { email: line.email } }),
    ]);
    if (maintainer) {
      summary.skipped.push({ email: line.email, reason: "already registered as a maintainer" });
      continue;
    }
    if (open) {
      summary.skipped.push({ email: line.email, reason: `already invited (${open.status.toLowerCase()}); use Remind` });
      continue;
    }
    if (suppressed) {
      summary.skipped.push({ email: line.email, reason: "unsubscribed from Mergio emails" });
      continue;
    }

    const token = newToken();
    const emailId = await prisma.$transaction(async (tx) => {
      const invitation = await tx.maintainerInvitation.create({
        data: {
          email: line.email,
          name: line.name,
          repoUrl: line.repoUrl,
          note,
          tokenHash: hashToken(token),
          invitedById: admin.id,
        },
      });
      return queueEmail(tx, "invitation.maintainer", {
        toEmail: line.email,
        invitationId: invitation.id,
        footerNote: "You're receiving this because a Mergio organizer invited you to join as a maintainer.",
        vars: {
          firstName: firstNameOf(line.name),
          inviterName: firstNameOf(admin.name),
          repoUrl: line.repoUrl,
          note,
          inviteUrl: inviteUrl(token),
        },
      });
    });
    emailIds.push(emailId);
    summary.invited.push(line.email);
  }
  deliverAfterResponse(emailIds);
  return summary;
}

/**
 * Sends a reminder with a new link (only the token's hash is stored, so the old link stops
 * working). Only for invitations nobody has used yet.
 */
export async function remindInvitation(id: string) {
  const invitation = await prisma.maintainerInvitation.findUnique({ where: { id } });
  if (!invitation || invitation.status !== "INVITED") return "This invitation can't be re-sent.";
  const token = newToken();
  const emailId = await prisma.$transaction(async (tx) => {
    await tx.maintainerInvitation.update({
      where: { id },
      data: { tokenHash: hashToken(token), sentCount: { increment: 1 }, lastSentAt: new Date() },
    });
    return queueEmail(tx, "invitation.reminder", {
      toEmail: invitation.email,
      invitationId: invitation.id,
      footerNote: "You're receiving this because a Mergio organizer invited you to join as a maintainer.",
      vars: { firstName: firstNameOf(invitation.name), repoUrl: invitation.repoUrl, inviteUrl: inviteUrl(token) },
    });
  });
  if (!emailId) return "Not sent: the address unsubscribed, or the reminder template is switched off.";
  deliverAfterResponse([emailId]);
  return null;
}

export async function revokeInvitation(id: string) {
  const { count } = await prisma.maintainerInvitation.updateMany({
    where: { id, status: "INVITED" },
    data: { status: "REVOKED" },
  });
  return count === 1 ? null : "Only invitations nobody has used yet can be revoked.";
}

/** The open invitation behind a link, if the link is still valid. */
export async function findInvitationByToken(token: string | undefined | null) {
  if (!token) return null;
  const invitation = await prisma.maintainerInvitation.findUnique({ where: { tokenHash: hashToken(token) } });
  return invitation && invitation.status !== "REVOKED" ? invitation : null;
}

/**
 * Links invitations to someone who just registered as a maintainer: the one in their invitation
 * cookie, and any sent to their email address. Marks them REGISTERED.
 */
export async function acceptInvitations(user: { id: string; email: string }, token: string | null) {
  const fromLink = await findInvitationByToken(token);
  await prisma.maintainerInvitation.updateMany({
    where: {
      status: "INVITED",
      OR: [{ email: user.email.toLowerCase() }, ...(fromLink ? [{ id: fromLink.id }] : [])],
    },
    data: { status: "REGISTERED", userId: user.id, acceptedAt: new Date() },
  });
}
