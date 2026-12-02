import { prisma } from "@repo/db";
import {
  deleteAdminAnnouncement,
  updateAdminAnnouncement,
  type AnnouncementsAdminDb,
} from "@/lib/announcements-service";
import { deliverAfterResponse } from "@/lib/email";
import { json, readJson, withRole } from "@/lib/rbac";

type RouteContext = { params: Promise<{ id: string }> };

function serviceErrorResponse(result: {
  status: number;
  message: string;
  fields?: Record<string, string>;
}) {
  return json(
    {
      error: {
        message: result.message,
        ...(result.fields ? { fields: result.fields } : {}),
      },
    },
    result.status,
  );
}

/**
 * PATCH /api/v1/admin/announcements/:id
 * Edits, pins/unpins, schedules, or immediately publishes an announcement.
 */
export const PATCH = withRole<RouteContext>(
  "ORGANIZER",
  async (request, { params }, { user }) => {
    const read = await readJson(request);
    if (!read.ok) return read.response;

    const { id } = await params;
    const result = await updateAdminAnnouncement(
      user,
      id,
      read.body,
      prisma as unknown as AnnouncementsAdminDb,
    );
    if (!result.ok) return serviceErrorResponse(result);

    deliverAfterResponse(result.emailIds);

    return json({
      announcement: result.announcement,
      notificationCount: result.notificationCount,
      queuedEmailCount: result.emailIds.length,
    });
  },
);

/**
 * DELETE /api/v1/admin/announcements/:id
 * Deletes an announcement.
 */
export const DELETE = withRole<RouteContext>(
  "ORGANIZER",
  async (_request, { params }, { user }) => {
    const { id } = await params;
    const result = await deleteAdminAnnouncement(
      user,
      id,
      prisma as unknown as AnnouncementsAdminDb,
    );
    if (!result.ok) return serviceErrorResponse(result);

    return json({ deleted: true, id: result.id });
  },
);
