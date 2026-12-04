import "server-only";
import { prisma } from "@repo/db";
import { verifyUnsubscribeToken } from "@repo/email";

// Unsubscribing (from the footer link, or the one-click List-Unsubscribe header). It stops
// announcements and invitations to the address; emails about the person's own account or project
// still arrive.

export function validUnsubscribe(email: string | null | undefined, token: string | null | undefined) {
  return Boolean(
    email && token && verifyUnsubscribeToken(email, token, process.env.BETTER_AUTH_SECRET ?? ""),
  );
}

export async function unsubscribe(email: string) {
  const address = email.trim().toLowerCase();
  await prisma.$transaction([
    prisma.emailSuppression.upsert({
      where: { email: address },
      create: { email: address, reason: "unsubscribed" },
      update: {},
    }),
    prisma.profile.updateMany({
      where: { user: { email: address } },
      data: { updatesOptIn: false },
    }),
    // Announcements and invitations already queued for them are not sent either.
    prisma.emailOutbox.updateMany({
      where: { toEmail: address, kind: "BULK", status: "PENDING" },
      data: { status: "CANCELLED", lastError: "Unsubscribed" },
    }),
  ]);
}

export async function resubscribe(email: string) {
  const address = email.trim().toLowerCase();
  await prisma.$transaction([
    prisma.emailSuppression.deleteMany({ where: { email: address } }),
    prisma.profile.updateMany({ where: { user: { email: address } }, data: { updatesOptIn: true } }),
  ]);
}
