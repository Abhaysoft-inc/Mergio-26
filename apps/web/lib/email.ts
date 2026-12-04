import "server-only";
import { after } from "next/server";
import type { Prisma, prisma } from "@repo/db";
import { unsubscribeUrl, type TemplateVars } from "@repo/email";
import { queueTemplateEmail, sendEmails } from "@repo/email/server";

// Email for the web app, on top of @repo/email. queueEmail() renders a template (as organizers
// last edited it in /admin/emails/templates) into the outbox inside the caller's transaction;
// deliverAfterResponse() sends it once the response has gone out. Anything that fails is retried
// by the backend worker.

type Db = Prisma.TransactionClient | typeof prisma;

export const siteUrl = () => (process.env.BETTER_AUTH_URL || "https://mergio.in").replace(/\/$/, "");

/** Signs unsubscribe links; the auth secret is already private to the server. */
const unsubscribeSecret = () => process.env.BETTER_AUTH_SECRET ?? "";

export const firstNameOf = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || "there";

export function unsubscribeLink(email: string) {
  return unsubscribeUrl(siteUrl(), email, unsubscribeSecret());
}

/**
 * Queues one email from a template. Returns the outbox id, or null when the template is switched
 * off or (announcements, invitations) the address unsubscribed.
 */
export function queueEmail(
  db: Db,
  key: string,
  input: {
    toEmail: string;
    toUserId?: string | null;
    vars: TemplateVars;
    footerNote?: string | null;
    announcementId?: string | null;
    invitationId?: string | null;
  },
) {
  return queueTemplateEmail(db, {
    ...input,
    key,
    vars: { siteUrl: siteUrl(), ...input.vars },
    unsubscribeUrl: unsubscribeLink(input.toEmail),
  });
}

/** Sends queued emails once the current response has finished (server actions and route handlers). */
export function deliverAfterResponse(ids: (string | null | undefined)[]) {
  const due = ids.filter((id): id is string => Boolean(id));
  if (due.length) after(() => sendEmails(due));
}
