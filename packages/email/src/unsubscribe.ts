import { createHmac, timingSafeEqual } from "node:crypto";

// Signed unsubscribe links: the token proves the link was made for this address, so nobody can
// unsubscribe someone else. No database row is needed until the link is used.

const sign = (email: string, secret: string) =>
  createHmac("sha256", secret).update(`unsubscribe:${email.trim().toLowerCase()}`).digest("base64url");

export function unsubscribeToken(email: string, secret: string) {
  return sign(email, secret);
}

export function verifyUnsubscribeToken(email: string, token: string, secret: string) {
  if (!email || !token || !secret) return false;
  const expected = Buffer.from(sign(email, secret));
  const given = Buffer.from(token);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

/** The link shown in the footer and in the List-Unsubscribe header. */
export function unsubscribeUrl(siteUrl: string, email: string, secret: string) {
  const params = new URLSearchParams({ email: email.trim().toLowerCase(), token: sign(email, secret) });
  return `${siteUrl.replace(/\/$/, "")}/unsubscribe?${params}`;
}

/** Minutes to wait before the next try, after `attempts` failed tries: 1, 2, 4, ... up to 6 h. */
export function retryDelayMinutes(attempts: number) {
  return Math.min(2 ** Math.max(0, attempts - 1), 360);
}
