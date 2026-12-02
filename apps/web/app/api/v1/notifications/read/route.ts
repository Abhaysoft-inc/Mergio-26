import { prisma } from "@repo/db";
import { markReadSchema } from "@/lib/notifications";
import { markNotificationsRead } from "@/lib/notifications-service";
import { apiError, json, readJson, withRole } from "@/lib/rbac";

/**
 * PATCH /api/v1/notifications/read
 * Marks the signed-in user's notifications as read. Body: {"ids": [...]} or {"all": true}.
 */
export const PATCH = withRole("SIGNED_IN", async (request, _context, { user }) => {
  const read = await readJson(request);
  if (!read.ok) return read.response;

  const parsed = markReadSchema.safeParse(read.body);
  if (!parsed.success) {
    return apiError(400, parsed.error.issues[0]?.message ?? "Invalid request body.");
  }

  const result = await markNotificationsRead(user.id, parsed.data, prisma);
  return json(result);
});
