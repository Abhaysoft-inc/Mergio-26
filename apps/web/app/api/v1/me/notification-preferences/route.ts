import { prisma } from "@repo/db";
import {
  getNotificationPreferences,
  updateNotificationPreferences,
} from "@repo/db/notifications";
import { parsePreferencePatchBody } from "@/lib/notifications";
import { apiError, json, readJson, withRole } from "@/lib/rbac";

/**
 * GET /api/v1/me/notification-preferences
 * Returns the signed-in user's per-category notification preferences.
 */
export const GET = withRole("SIGNED_IN", async (_request, _context, { user }) => {
  const preferences = await getNotificationPreferences(user.id, prisma);
  return json({ preferences });
});

/**
 * PATCH /api/v1/me/notification-preferences
 * Updates per-category mute settings for the signed-in user.
 * Body: {"preferences": [{"category": "...", "inAppEnabled"?: boolean, "emailEnabled"?: boolean}]}
 * or {"category": "...", "inAppEnabled"?: boolean, "emailEnabled"?: boolean}.
 */
export const PATCH = withRole("SIGNED_IN", async (request, _context, { user }) => {
  const read = await readJson(request);
  if (!read.ok) return read.response;

  const parsed = parsePreferencePatchBody(read.body);
  if (!parsed.ok) return apiError(400, parsed.message);

  const preferences = await updateNotificationPreferences(user.id, parsed.patches, prisma);
  return json({ preferences });
});
