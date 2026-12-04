import { prisma } from "@repo/db";
import {
  listUserFollowedProjects,
  parseFollowedProjectsQuery,
} from "@/lib/project-follows-service";
import { apiError, json, withRole } from "@/lib/rbac";

/**
 * GET /api/v1/me/followed-projects?page=1&pageSize=25
 * Lists the signed-in user's followed live projects in the active season.
 */
export const GET = withRole("SIGNED_IN", async (request, _context, { user }) => {
  const parsed = parseFollowedProjectsQuery(new URL(request.url).searchParams);
  if (!parsed.ok) return apiError(400, parsed.message);

  const result = await listUserFollowedProjects(
    user.id,
    { page: parsed.page, pageSize: parsed.pageSize },
    prisma,
  );
  return json(result);
});
