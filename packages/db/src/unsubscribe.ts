// Signed per-category email unsubscribe tokens verified in /api/v1/unsubscribe
// and embedded in EmailOutbox footers / List-Unsubscribe headers.

import { createHmac, timingSafeEqual } from "node:crypto";
import {
  isNotificationCategory,
  notificationCategoryInfo,
  type NotificationCategory,
} from "./notification-categories";

type UnsubscribePayload = {
  v: 1;
  u: string;
  c: NotificationCategory;
};

function nonEmpty(value: string | undefined | null): string | null {
  const trimmed = value?.trim();
  return trimmed && trimmed.length > 0 ? trimmed : null;
}

export function resolveUnsubscribeSecret(override?: string): string | null {
  return (
    nonEmpty(override) ??
    nonEmpty(process.env.NOTIFICATION_UNSUBSCRIBE_SECRET) ??
    nonEmpty(process.env.BETTER_AUTH_SECRET)
  );
}

/**
 * Resolves the canonical web origin hosting `/api/v1/unsubscribe`.
 * Checks `NEXT_PUBLIC_WEB_URL` before `BETTER_AUTH_URL` so super-admin never emits `admin.*` links.
 */
export function resolveUnsubscribeBaseUrl(override?: string): string | null {
  const raw =
    nonEmpty(override) ??
    nonEmpty(process.env.EMAIL_UNSUBSCRIBE_BASE_URL) ??
    nonEmpty(process.env.NEXT_PUBLIC_WEB_URL) ??
    nonEmpty(process.env.BETTER_AUTH_URL);
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
    return raw.replace(/\/$/, "");
  } catch {
    return null;
  }
}

/** Shared public web origin resolver for email CTAs and unsubscribe links. */
export const resolveAppBaseUrl = resolveUnsubscribeBaseUrl;

function signPayload(encodedPayload: string, secret: string): string {
  return createHmac("sha256", secret).update(encodedPayload).digest("base64url");
}

/**
 * Creates an HMAC-SHA256 signed token for one-click per-category email unsubscribe.
 * Does not expose raw user IDs as plaintext URL parameters.
 */
export function createUnsubscribeToken(
  userId: string,
  category: NotificationCategory,
  secretOverride?: string,
): string {
  if (!userId) throw new Error("userId is required for unsubscribe token.");
  const meta = notificationCategoryInfo(category);
  if (!meta?.supportsEmail) {
    throw new Error(`Category ${category} does not support email notifications.`);
  }
  const secret = resolveUnsubscribeSecret(secretOverride);
  if (!secret) {
    throw new Error("BETTER_AUTH_SECRET or NOTIFICATION_UNSUBSCRIBE_SECRET must be set.");
  }

  const payload: UnsubscribePayload = { v: 1, u: userId, c: category };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = signPayload(encoded, secret);
  return `${encoded}.${sig}`;
}

export type VerifyUnsubscribeResult =
  | { ok: true; userId: string; category: NotificationCategory }
  | { ok: false; reason: string };

/** Verifies an unsubscribe token in constant time and validates its category. */
export function verifyUnsubscribeToken(
  token: string,
  secretOverride?: string,
): VerifyUnsubscribeResult {
  const secret = resolveUnsubscribeSecret(secretOverride);
  if (!secret) return { ok: false, reason: "Unsubscribe secret is not configured." };

  const parts = token.split(".");
  if (parts.length !== 2 || !parts[0] || !parts[1]) {
    return { ok: false, reason: "Malformed unsubscribe token." };
  }
  const [encoded, providedSig] = parts;
  const expectedSig = signPayload(encoded, secret);

  const providedBuf = Buffer.from(providedSig, "utf8");
  const expectedBuf = Buffer.from(expectedSig, "utf8");
  if (
    providedBuf.length !== expectedBuf.length ||
    !timingSafeEqual(providedBuf, expectedBuf)
  ) {
    return { ok: false, reason: "Invalid unsubscribe signature." };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
  } catch {
    return { ok: false, reason: "Invalid unsubscribe payload." };
  }

  if (
    typeof parsed !== "object" ||
    parsed === null ||
    (parsed as { v?: unknown }).v !== 1 ||
    typeof (parsed as { u?: unknown }).u !== "string" ||
    (parsed as { u: string }).u.length === 0 ||
    !isNotificationCategory((parsed as { c?: unknown }).c)
  ) {
    return { ok: false, reason: "Invalid unsubscribe payload." };
  }

  const { u: userId, c: category } = parsed as UnsubscribePayload;
  const meta = notificationCategoryInfo(category);
  if (!meta?.supportsEmail) {
    return { ok: false, reason: "Category does not support email." };
  }

  return { ok: true, userId, category };
}

export function buildUnsubscribeUrl(
  userId: string,
  category: NotificationCategory,
  options: { baseUrl?: string; secret?: string } = {},
): string {
  const baseUrl = resolveUnsubscribeBaseUrl(options.baseUrl);
  if (!baseUrl) {
    throw new Error(
      "EMAIL_UNSUBSCRIBE_BASE_URL, NEXT_PUBLIC_WEB_URL, or BETTER_AUTH_URL must be set to a valid http(s) URL.",
    );
  }
  const token = createUnsubscribeToken(userId, category, options.secret);
  return `${baseUrl}/api/v1/unsubscribe?token=${encodeURIComponent(token)}`;
}
