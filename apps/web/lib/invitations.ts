import "server-only";
import { createHash } from "node:crypto";
import { prisma } from "@repo/db";

// Maintainer invitations. Organizers send them from the admin panel (apps/super-admin,
// /emails/invitations); the email's link (/invite/<token>) leads here, to registration with the
// maintainer role picked. The invitation then follows them: REGISTERED when they register as a
// maintainer, SUBMITTED and APPROVED with their project (see changeProjectStatus).

/** The cookie that carries an invitation through GitHub sign-in to registration. */
export const INVITE_COOKIE = "mergio_invite";

/** Must match the admin panel's hash (apps/super-admin/lib/emails/invitations.ts). */
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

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
