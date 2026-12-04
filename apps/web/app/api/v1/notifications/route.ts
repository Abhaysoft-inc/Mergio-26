import type { NextRequest } from "next/server";
import { prisma } from "@repo/db";
import { listUserNotifications } from "@/lib/notifications-service";
import { apiError, json, withRole } from "@/lib/rbac";

/**
 * GET /api/v1/notifications?unread=1&limit=20&cursor=...
 * Lists the signed-in user's in-app notifications, newest first, with unreadCount.
 */
export const GET = withRole("SIGNED_IN", async (request, _context, { user }) => {
  const params = (request as NextRequest).nextUrl.searchParams;
  const unreadParam = params.get("unread");
  const unreadOnly = unreadParam === "1" || unreadParam === "true";

  const rawLimit = params.get("limit");
  const limit = rawLimit === null ? 20 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    return apiError(400, "limit must be an integer between 1 and 50.");
  }

  const cursor = params.get("cursor")?.trim() || null;
  const result = await listUserNotifications(user.id, { unreadOnly, cursor, limit }, prisma);
  return json(result);
});
