import "server-only";
import { after } from "next/server";
import type { Prisma, prisma } from "@repo/db";
import { resolveAppBaseUrl } from "@repo/db/unsubscribe";
import { escapeHtml, type TemplateVars } from "@repo/email";
import {
  emailConfigured,
  queueTemplateEmail,
  renderTemplateEmail,
  sendEmails,
} from "@repo/email/server";
import { createEmailUnsubscribeLink } from "./email-unsubscribe";

// Email helpers for the web app on top of @repo/email. queueEmail() / renderTemplateEmail()
// render organizer-customizable templates (as organizers last edited them in the admin panel)
// into the outbox inside the caller's transaction; deliverAfterResponse() triggers non-blocking
// fast-path delivery via sendEmails(), claiming rows atomically (SENDING) unless disabled by
// EMAIL_FAST_PATH="false" so the backend retry worker never double-sends.

type Db = Prisma.TransactionClient | typeof prisma;

export { escapeHtml, renderTemplateEmail };

export const siteUrl = () => resolveAppBaseUrl() ?? "https://mergio.in";

export const firstNameOf = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || "there";

export function unsubscribeLink(email: string) {
  return createEmailUnsubscribeLink(siteUrl(), email);
}

/**
 * Queues one email from a template. Returns the outbox id, or null when the template is switched
 * off, the recipient user is banned, or (for BULK emails) the address unsubscribed.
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
 * Sends queued emails once the current response finishes when Resend is configured and
 * `EMAIL_FAST_PATH` is not explicitly set to `"false"`. Failed sends retry via apps/backend.
 */
export function deliverAfterResponse(ids: (string | null | undefined)[]) {
  if (process.env.EMAIL_FAST_PATH === "false" || !emailConfigured()) return;
  const due = ids.filter((id): id is string => Boolean(id));
  if (due.length) after(() => sendEmails(due));
}
