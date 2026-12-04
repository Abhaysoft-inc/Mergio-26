import "server-only";
import { after } from "next/server";
import { resolveAppBaseUrl } from "@repo/db/unsubscribe";
import { escapeHtml } from "@repo/email";
import { emailConfigured, renderTemplateEmail, sendEmails } from "@repo/email/server";

export { escapeHtml, renderTemplateEmail };

export const siteUrl = () => resolveAppBaseUrl() ?? "https://mergio.in";
export const firstNameOf = (name: string | null | undefined) => name?.trim().split(/\s+/)[0] || "there";

/**
 * Optionally triggers fast-path delivery after the server action response finishes when
 * Resend is configured and `EMAIL_FAST_PATH` is not explicitly `"false"`, keeping atomic
 * `SENDING` lock coordination with the backend retry worker.
 */
export function deliverAfterResponse(ids: (string | null | undefined)[]) {
  if (process.env.EMAIL_FAST_PATH === "false" || !emailConfigured()) return;
  const due = ids.filter((id): id is string => Boolean(id));
  if (due.length) after(() => sendEmails(due));
}
