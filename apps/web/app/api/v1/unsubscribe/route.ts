import type { NextRequest } from "next/server";
import { prisma } from "@repo/db";
import { escapeHtml } from "@repo/db/email";
import { notificationCategoryInfo } from "@repo/db/notification-categories";
import { updateNotificationPreferences } from "@repo/db/notifications";
import { verifyUnsubscribeToken } from "@repo/db/unsubscribe";

function htmlResponse(title: string, message: string, status: number) {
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
    <p style="margin:0 0 20px;color:#a3aab8">${escapeHtml(message)}</p>
    <a href="/notifications" style="display:inline-block;padding:10px 16px;border-radius:10px;background:#8ccbff;color:#0b0d12;text-decoration:none;font-weight:600">Manage notification preferences</a>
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

async function applyUnsubscribe(token: string) {
  const verified = verifyUnsubscribeToken(token);
  if (!verified.ok) return verified;

  await updateNotificationPreferences(
    verified.userId,
    [{ category: verified.category, emailEnabled: false }],
    prisma,
  );
  const meta = notificationCategoryInfo(verified.category);
  return {
    ok: true as const,
    category: verified.category,
    label: meta?.label ?? verified.category,
  };
}

/**
 * GET /api/v1/unsubscribe?token=...
 * One-click per-category email unsubscribe link (HMAC-signed, no session required).
 */
export async function GET(request: NextRequest) {
  const token = request.nextUrl.searchParams.get("token")?.trim() ?? "";
  if (!token) {
    return htmlResponse("Invalid unsubscribe link", "Missing unsubscribe token.", 400);
  }
  const result = await applyUnsubscribe(token);
  if (!result.ok) {
    return htmlResponse("Invalid unsubscribe link", result.reason, 400);
  }
  return htmlResponse(
    "Unsubscribed",
    `You will no longer receive "${result.label}" emails. Other notification categories remain unchanged.`,
    200,
  );
}

/**
 * POST /api/v1/unsubscribe?token=...
 * Supports RFC 8058 one-click unsubscribe from email clients.
 */
export async function POST(request: NextRequest) {
  let token = request.nextUrl.searchParams.get("token")?.trim() ?? "";
  if (!token) {
    const contentType = request.headers.get("content-type")?.toLowerCase() ?? "";
    if (contentType.includes("application/json")) {
      const body = (await request.json().catch(() => null)) as { token?: unknown } | null;
      if (typeof body?.token === "string") token = body.token.trim();
    } else if (contentType.includes("application/x-www-form-urlencoded")) {
      const text = await request.text().catch(() => "");
      token = new URLSearchParams(text).get("token")?.trim() ?? "";
    }
  }
  if (!token) {
    return Response.json(
      { error: { message: "Missing unsubscribe token." } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  const result = await applyUnsubscribe(token);
  if (!result.ok) {
    return Response.json(
      { error: { message: result.reason } },
      { status: 400, headers: { "Cache-Control": "no-store" } },
    );
  }
  return Response.json(
    { ok: true, category: result.category },
    { status: 200, headers: { "Cache-Control": "no-store" } },
  );
}
