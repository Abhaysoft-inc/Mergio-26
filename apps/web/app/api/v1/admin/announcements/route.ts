import type { NextRequest } from "next/server";
import { prisma } from "@repo/db";
import {
  createAdminAnnouncement,
  listAdminAnnouncements,
  type AnnouncementsAdminDb,
} from "@/lib/announcements-service";
import { deliverAfterResponse } from "@/lib/email";
import { apiError, json, readJson, withRole } from "@/lib/rbac";

const VALID_STATUSES = new Set(["draft", "scheduled", "published"]);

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
 * GET /api/v1/admin/announcements?status=draft|scheduled|published&limit=100
 * Lists all announcements for organizers.
 */
export const GET = withRole("ORGANIZER", async (request, _context, { user }) => {
  const params = (request as NextRequest).nextUrl.searchParams;
  const rawStatus = params.get("status");
  if (rawStatus !== null && rawStatus !== "" && !VALID_STATUSES.has(rawStatus)) {
    return apiError(400, "status must be draft, scheduled, or published.");
  }

  const rawLimit = params.get("limit");
  const limit = rawLimit === null ? 100 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return apiError(400, "limit must be an integer between 1 and 100.");
  }

  const result = await listAdminAnnouncements(
    user,
    {
      status: rawStatus ? (rawStatus as "draft" | "scheduled" | "published") : null,
      limit,
    },
    prisma as unknown as AnnouncementsAdminDb,
  );

  if (!result.ok) return serviceErrorResponse(result);
  return json({ announcements: result.announcements });
});

/**
 * POST /api/v1/admin/announcements
 * Creates a draft, scheduled, or immediately published announcement.
 */
export const POST = withRole("ORGANIZER", async (request, _context, { user }) => {
  const read = await readJson(request);
  if (!read.ok) return read.response;

  const result = await createAdminAnnouncement(
    user,
    read.body,
    prisma as unknown as AnnouncementsAdminDb,
  );
  if (!result.ok) return serviceErrorResponse(result);

  deliverAfterResponse(result.emailIds);

  return json(
    {
      announcement: result.announcement,
      notificationCount: result.notificationCount,
      queuedEmailCount: result.emailIds.length,
    },
    201,
  );
});
