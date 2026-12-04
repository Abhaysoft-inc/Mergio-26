import "server-only";
import { after } from "next/server";
import type { Prisma, prisma } from "@repo/db";
import { resolveAppBaseUrl, resolveUnsubscribeSecret } from "@repo/db/unsubscribe";
import { unsubscribeUrl, type TemplateVars } from "@repo/email";
import { emailConfigured, queueTemplateEmail, sendEmails } from "@repo/email/server";

// Email for the admin panel, on top of @repo/email. queueEmail() renders a template (as organizers
// last edited it in /emails/templates) into the outbox inside the caller's transaction;
// deliverAfterResponse() triggers non-blocking fast-path delivery unless disabled via
// `EMAIL_FAST_PATH="false"`. Anything that fails is retried by the backend worker.

type Db = Prisma.TransactionClient | typeof prisma;

export const siteUrl = () => resolveAppBaseUrl() ?? "https://mergio.in";

/** Signs bulk unsubscribe links using the same secret precedence (`NOTIFICATION_UNSUBSCRIBE_SECRET || BETTER_AUTH_SECRET`) as apps/web verification. */
const unsubscribeSecret = () => resolveUnsubscribeSecret() ?? "";

export const firstNameOf = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || "there";

export function unsubscribeLink(email: string) {
  return unsubscribeUrl(siteUrl(), email, unsubscribeSecret());
}

/**
 * Queues one email from a template. Returns the outbox id, or null when the template is switched
 * off, the recipient user is banned, or (announcements, invitations) the address unsubscribed.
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
    dedupeKey?: string | null;
  },
) {
  return queueTemplateEmail(db, {
    ...input,
    key,
    vars: { siteUrl: siteUrl(), ...input.vars },
    unsubscribeUrl: unsubscribeLink(input.toEmail),
  });
}

/**
 * Sends queued emails once the current response has finished when Resend is configured and
 * `EMAIL_FAST_PATH` is not explicitly set to `"false"`.
 */
export function deliverAfterResponse(ids: (string | null | undefined)[]) {
  if (process.env.EMAIL_FAST_PATH === "false" || !emailConfigured()) return;
  const due = ids.filter((id): id is string => Boolean(id));
  if (due.length) after(() => sendEmails(due));
}
