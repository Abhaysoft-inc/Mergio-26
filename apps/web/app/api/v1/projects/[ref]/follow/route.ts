import { prisma } from "@repo/db";
import { followProjectByRef, unfollowProjectByRef } from "@/lib/project-follows-service";
import { apiError, json, readJson, withRole } from "@/lib/rbac";

type RouteContext = { params: Promise<{ ref: string }> };

/**
 * POST /api/v1/projects/{ref}/follow
 * Idempotently follows a live active-season project identified by id or slug.
 * Requires an application/json body (e.g. `{}`) to enforce the app's CSRF convention.
 */
export const POST = withRole<RouteContext>(
  "SIGNED_IN",
  async (request, { params }, { user }) => {
    const read = await readJson(request);
    if (!read.ok) return read.response;

    const { ref } = await params;
    const result = await followProjectByRef(user.id, ref, prisma);
    if (!result.ok) return apiError(result.status, result.message);

    return json(result.data);
  },
);

/**
 * DELETE /api/v1/projects/{ref}/follow
 * Idempotently unfollows a project identified by id or slug (including archived or
 * previously approved unpublished projects). Requires an application/json body (`{}`).
 */
export const DELETE = withRole<RouteContext>(
  "SIGNED_IN",
  async (request, { params }, { user }) => {
    const read = await readJson(request);
    if (!read.ok) return read.response;

    const { ref } = await params;
    const result = await unfollowProjectByRef(user.id, ref, prisma);
    if (!result.ok) return apiError(result.status, result.message);

    return json(result.data);
  },
);
