import { resolveUnsubscribeSecret } from "@repo/db/unsubscribe";
import { unsubscribeToken, unsubscribeUrl, verifyUnsubscribeToken } from "@repo/email";

/**
 * Resolves the HMAC secret for global email suppression links (`/unsubscribe`,
 * `/api/v1/email/unsubscribe`), using the exact same precedence as per-category
 * tokens: `NOTIFICATION_UNSUBSCRIBE_SECRET || BETTER_AUTH_SECRET`.
 */
export function resolveGlobalUnsubscribeSecret(override?: string): string {
  return resolveUnsubscribeSecret(override) ?? "";
}

/** Signs a global bulk-email unsubscribe URL using the resolved unsubscribe secret. */
export function createEmailUnsubscribeLink(
  baseUrl: string,
  email: string,
  secretOverride?: string,
): string {
  return unsubscribeUrl(baseUrl, email, resolveGlobalUnsubscribeSecret(secretOverride));
}

/** Signs a raw global bulk-email unsubscribe token using the resolved unsubscribe secret. */
export function createEmailUnsubscribeToken(email: string, secretOverride?: string): string {
  return unsubscribeToken(email, resolveGlobalUnsubscribeSecret(secretOverride));
}

/**
 * Verifies a global bulk-email unsubscribe token using the exact same secret
 * selection (`NOTIFICATION_UNSUBSCRIBE_SECRET || BETTER_AUTH_SECRET`).
 */
export function validUnsubscribe(
  email: string | null | undefined,
  token: string | null | undefined,
  secretOverride?: string,
): boolean {
  const secret = resolveGlobalUnsubscribeSecret(secretOverride);
  return Boolean(email && token && secret && verifyUnsubscribeToken(email, token, secret));
}
