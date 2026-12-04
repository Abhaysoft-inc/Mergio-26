import type { NextRequest } from "next/server";
import { prisma } from "@repo/db";
import { ANNOUNCEMENT_AUDIENCES, type AnnouncementAudienceValue } from "@/lib/announcements-schema";
import { listPublicAnnouncements } from "@/lib/announcements-service";
import { getRoles, getSession, getUserRegistrations } from "@/lib/dal";
import { apiError, json } from "@/lib/rbac";

/**
 * GET /api/v1/announcements?audience=...&limit=20
 * Returns published announcements filtered server-side by the viewer's eligible audiences.
 */
export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const rawLimit = params.get("limit");
  const limit = rawLimit === null ? 20 : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > 50) {
    return apiError(400, "limit must be an integer between 1 and 50.");
  }

  const rawAudience = params.get("audience");
  let audience: AnnouncementAudienceValue | null = null;
  if (rawAudience !== null && rawAudience !== "") {
    if (!(ANNOUNCEMENT_AUDIENCES as readonly string[]).includes(rawAudience)) {
      return apiError(400, "Invalid announcement audience.");
    }
    audience = rawAudience as AnnouncementAudienceValue;
  }

  const [session, roles] = await Promise.all([getSession(), getRoles()]);
  const registrations = session ? await getUserRegistrations(session.user.id) : [];
  const hasMaintainerRegistration = registrations.some(
    (registration) => registration.role === "MAINTAINER" && registration.status !== "REJECTED",
  );
  const result = await listPublicAnnouncements(
    roles,
    {
      audience,
      limit,
      isAuthenticated: Boolean(session),
      hasMaintainerRegistration,
    },
    prisma,
  );

  if (!result.ok) {
    return apiError(result.status, result.message);
  }

  return json({
    announcements: result.announcements,
    allowedAudiences: result.allowedAudiences,
  });
}
