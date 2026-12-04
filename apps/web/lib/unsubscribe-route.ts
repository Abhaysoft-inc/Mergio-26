import type { NextRequest } from "next/server";
import { prisma } from "@repo/db";
import { escapeHtml } from "@repo/db/email";
import { notificationCategoryInfo } from "@repo/db/notification-categories";
import { updateNotificationPreferences } from "@repo/db/notifications";
import { verifyUnsubscribeToken } from "@repo/db/unsubscribe";

export type UnsubscribeRouteDeps = {
  prisma: Parameters<typeof updateNotificationPreferences>[2];
  verifyToken: typeof verifyUnsubscribeToken;
  updatePreferences: typeof updateNotificationPreferences;
  getCategoryInfo: typeof notificationCategoryInfo;
};

const defaultDeps: UnsubscribeRouteDeps = {
  prisma,
  verifyToken: verifyUnsubscribeToken,
  updatePreferences: updateNotificationPreferences,
  getCategoryInfo: notificationCategoryInfo,
};

function renderPage(
  title: string,
  bodyHtml: string,
  status: number,
) {
  const html = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(title)} — Mergio</title>
</head>
<body style="margin:0;padding:48px 20px;font-family:system-ui,-apple-system,'Segoe UI',sans-serif;background:#0b0d12;color:#edf0f5;line-height:1.6">
  <main style="max-width:480px;margin:0 auto;padding:28px;border:1px solid #232835;border-radius:16px;background:#10131a">
    <h1 style="margin:0 0 12px;font-size:22px">${escapeHtml(title)}</h1>
    ${bodyHtml}
    <a href="/notifications" style="display:inline-block;margin-top:16px;color:#8ccbff;text-decoration:none;font-size:14px;font-weight:500">Manage notification preferences</a>
  </main>
</body>
</html>`;

  return new Response(html, {
    status,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function htmlMessage(title: string, message: string, status: number) {
  return renderPage(
    title,
    `<p style="margin:0;color:#a3aab8">${escapeHtml(message)}</p>`,
    status,
  );
}

function htmlConfirm(label: string, token: string) {
  return renderPage(
    "Confirm unsubscribe",
    `<p style="margin:0 0 20px;color:#a3aab8">Stop receiving &ldquo;${escapeHtml(label)}&rdquo; notification emails? Other notification categories remain unchanged.</p>
    <form method="post" action="/api/v1/unsubscribe" style="margin:0">
      <input type="hidden" name="token" value="${escapeHtml(token)}" />
      <input type="hidden" name="confirm" value="1" />
      <button type="submit" style="display:inline-block;padding:10px 18px;border:0;border-radius:10px;background:#8ccbff;color:#0b0d12;font:inherit;font-weight:600;cursor:pointer">Confirm unsubscribe</button>
    </form>`,
    200,
  );
}

/**
 * Builds `GET` and `POST` handlers for `/api/v1/unsubscribe`.
 *
 * Security behavior:
 * - `GET` validates the HMAC token without mutating preferences and renders an explicit
 *   HTML POST confirmation form, preventing mail scanners/prefetchers from unsubscribing users.
 * - `POST` performs the idempotent unsubscribe and supports RFC 8058 `List-Unsubscribe=One-Click`,
 *   JSON API requests, and confirmation form submissions.
 */
export function createUnsubscribeHandlers(deps: UnsubscribeRouteDeps = defaultDeps) {
  async function applyUnsubscribe(token: string) {
    const verified = deps.verifyToken(token);
    if (!verified.ok) return verified;

    await deps.updatePreferences(
      verified.userId,
      [{ category: verified.category, emailEnabled: false }],
      deps.prisma,
    );
    const meta = deps.getCategoryInfo(verified.category);
    return {
      ok: true as const,
      category: verified.category,
      label: meta?.label ?? verified.category,
    };
  }

  async function GET(request: NextRequest) {
    const token = request.nextUrl.searchParams.get("token")?.trim() ?? "";
    if (!token) {
      return htmlMessage("Invalid unsubscribe link", "Missing unsubscribe token.", 400);
    }

    const verified = deps.verifyToken(token);
    if (!verified.ok) {
      return htmlMessage("Invalid unsubscribe link", verified.reason, 400);
    }

    const meta = deps.getCategoryInfo(verified.category);
    return htmlConfirm(meta?.label ?? verified.category, token);
  }

  async function POST(request: NextRequest) {
    let token = request.nextUrl.searchParams.get("token")?.trim() ?? "";
    const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
    let formParams: URLSearchParams | null = null;

    if (contentType.includes("application/json")) {
      const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
      if (!token && typeof body?.token === "string") token = body.token.trim();
    } else if (contentType.includes("application/x-www-form-urlencoded")) {
      const text = await request.text().catch(() => "");
      formParams = new URLSearchParams(text);
      if (!token) token = formParams.get("token")?.trim() ?? "";
    }

    const wantsHtml =
      formParams !== null &&
      formParams.get("confirm") === "1" &&
      !formParams.has("List-Unsubscribe");

    if (!token) {
      if (wantsHtml) {
        return htmlMessage("Invalid unsubscribe link", "Missing unsubscribe token.", 400);
      }
      return Response.json(
        { error: { message: "Missing unsubscribe token." } },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    const result = await applyUnsubscribe(token);
    if (!result.ok) {
      if (wantsHtml) {
        return htmlMessage("Invalid unsubscribe link", result.reason, 400);
      }
      return Response.json(
        { error: { message: result.reason } },
        { status: 400, headers: { "Cache-Control": "no-store" } },
      );
    }

    if (wantsHtml) {
      return htmlMessage(
        "Unsubscribed",
        `You will no longer receive "${result.label}" emails. Other notification categories remain unchanged.`,
        200,
      );
    }

    return Response.json(
      { ok: true, category: result.category },
      { status: 200, headers: { "Cache-Control": "no-store" } },
    );
  }

  return { GET, POST };
}
