import type { PrismaClient } from "@repo/db";
import {
  LIVE_PROJECT_WHERE,
  followProject,
  getProjectFollowerCount,
  isFollowingProject,
  listFollowedProjects,
  unfollowProject,
  type FollowedProjectItem,
} from "@repo/db/project-follows";
import { resolveRules } from "@repo/scoring";
import {
  activeProgramRepoWhere,
  presentProgramIssue,
  PROGRAM_ISSUE_SELECT,
  type DashboardIssueItem,
} from "./issues";

export type ProjectFollowServiceDb = Pick<PrismaClient, "season" | "project" | "projectFollow">;
export type FollowedProjectsDashboardDb = ProjectFollowServiceDb & Pick<PrismaClient, "programIssue">;

export type ServiceFailure = {
  ok: false;
  status: 400 | 404;
  message: string;
};

export type FollowMutationData = {
  followed: boolean;
  created?: boolean;
  removed?: boolean;
  projectId: string;
  slug: string;
  followerCount: number;
};

export type ServiceSuccess<T> = {
  ok: true;
  data: T;
};

export type FollowedProjectApiRepo = {
  id: string;
  githubRepoId: string;
  fullName: string;
  owner: string;
  name: string;
  url: string;
  trackingStatus: string;
};

export type FollowedProjectApiItem = {
  followId: string;
  followedAt: string;
  followed: true;
  followerCount: number;
  project: {
    id: string;
    slug: string;
    name: string;
    description: string;
    techStack: string[];
    difficulty: {
      beginner: number;
      intermediate: number;
      advanced: number;
    };
    logoUrl: string | null;
    discordChannel: string | null;
    contributingUrl: string | null;
    expectedMentors: number;
    license: string;
    approvedAt: string | null;
    repos: FollowedProjectApiRepo[];
  };
};

export type FollowedProjectsResponseData = {
  season: { slug: string; name: string } | null;
  projects: FollowedProjectApiItem[];
  page: number;
  pageSize: number;
  total: number;
  pages: number;
};

const DEFAULT_PAGE_SIZE = 25;
const MAX_PAGE_SIZE = 50;

export function parseFollowedProjectsQuery(
  searchParams: URLSearchParams,
): { ok: true; page: number; pageSize: number } | { ok: false; message: string } {
  const rawPage = searchParams.get("page");
  const page = rawPage === null ? 1 : Number(rawPage);
  if (!Number.isInteger(page) || page < 1) {
    return { ok: false, message: "page must be a positive integer." };
  }

  const rawPageSize = searchParams.get("pageSize");
  const pageSize = rawPageSize === null ? DEFAULT_PAGE_SIZE : Number(rawPageSize);
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > MAX_PAGE_SIZE) {
    return {
      ok: false,
      message: `pageSize must be an integer between 1 and ${MAX_PAGE_SIZE}.`,
    };
  }

  return { ok: true, page, pageSize };
}

async function getActiveSeason(db: Pick<PrismaClient, "season">) {
  return db.season.findFirst({
    where: { isActive: true },
    orderBy: { createdAt: "desc" },
    select: { id: true, slug: true, name: true },
  });
}

/**
 * Follows a live, active-season project resolved by `id` or active-season `slug`.
 * Returns 404 for draft, rejected, unpublished, archived, or missing projects.
 */
export async function followProjectByRef(
  userId: string,
  ref: string,
  db: ProjectFollowServiceDb,
): Promise<ServiceSuccess<FollowMutationData> | ServiceFailure> {
  const trimmed = ref.trim();
  if (!trimmed) {
    return { ok: false, status: 404, message: "Project not found." };
  }

  const season = await getActiveSeason(db);
  if (!season) {
    return { ok: false, status: 404, message: "Project not found." };
  }

  const project = await db.project.findFirst({
    where: {
      seasonId: season.id,
      OR: [{ id: trimmed }, { slug: trimmed }],
      ...LIVE_PROJECT_WHERE,
    },
    select: { id: true, slug: true },
  });

  if (!project) {
    return { ok: false, status: 404, message: "Project not found." };
  }

  const followResult = await followProject(
    {
      userId,
      projectId: project.id,
      seasonId: season.id,
    },
    db,
  );

  if (!followResult.projectFound) {
    return { ok: false, status: 404, message: "Project not found." };
  }

  const followerCount = await getProjectFollowerCount(
    {
      projectId: project.id,
      seasonId: season.id,
    },
    db,
  );

  return {
    ok: true,
    data: {
      followed: true,
      created: followResult.created,
      projectId: project.id,
      slug: project.slug,
      followerCount,
    },
  };
}

/**
 * Unfollows a project resolved globally by `id` or by active-season `slug`.
 * Allows idempotent cleanup of archived projects (by `id`) and previously approved
 * unpublished projects while protecting never-approved drafts and rejected apps.
 */
export async function unfollowProjectByRef(
  userId: string,
  ref: string,
  db: ProjectFollowServiceDb,
): Promise<ServiceSuccess<FollowMutationData> | ServiceFailure> {
  const trimmed = ref.trim();
  if (!trimmed) {
    return { ok: false, status: 404, message: "Project not found." };
  }

  const season = await getActiveSeason(db);
  const candidates = await db.project.findMany({
    where: season
      ? { OR: [{ id: trimmed }, { seasonId: season.id, slug: trimmed }] }
      : { id: trimmed },
    select: {
      id: true,
      slug: true,
      status: true,
      approvedAt: true,
    },
    take: 2,
  });

  const project = candidates.find((candidate) => candidate.id === trimmed) ?? candidates[0] ?? null;

  if (!project) {
    return { ok: false, status: 404, message: "Project not found." };
  }

  const previouslyApprovedOrLive =
    project.status === "APPROVED" || project.approvedAt !== null;
  const userFollowsRaw = previouslyApprovedOrLive
    ? true
    : await isFollowingProject(
        {
          userId,
          projectId: project.id,
          includeNonLive: true,
        },
        db,
      );

  if (!previouslyApprovedOrLive && !userFollowsRaw) {
    return { ok: false, status: 404, message: "Project not found." };
  }

  const unfollowResult = await unfollowProject(
    {
      userId,
      projectId: project.id,
    },
    db,
  );

  const followerCount = season
    ? await getProjectFollowerCount(
        {
          projectId: project.id,
          seasonId: season.id,
        },
        db,
      )
    : 0;

  return {
    ok: true,
    data: {
      followed: false,
      removed: unfollowResult.removed,
      projectId: project.id,
      slug: project.slug,
      followerCount,
    },
  };
}

/**
 * Lists the signed-in user's followed live projects for the active season with
 * deterministic ordering, batched follower counts, and pagination.
 */
export async function listUserFollowedProjects(
  userId: string,
  options: { page?: number; pageSize?: number },
  db: ProjectFollowServiceDb,
): Promise<FollowedProjectsResponseData> {
  const page = Math.max(1, options.page ?? 1);
  const pageSize = Math.min(MAX_PAGE_SIZE, Math.max(1, options.pageSize ?? DEFAULT_PAGE_SIZE));

  const season = await getActiveSeason(db);
  if (!season) {
    return {
      season: null,
      projects: [],
      page: 1,
      pageSize,
      total: 0,
      pages: 1,
    };
  }

  const allItems = await listFollowedProjects(
    {
      userId,
      seasonId: season.id,
    },
    db,
  );

  const total = allItems.length;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const slice = allItems.slice((page - 1) * pageSize, page * pageSize);

  const projectIds = slice.map((item) => item.project.id);
  const countsByProjectId = await getFollowerCountsMap(projectIds, db);

  return {
    season: { slug: season.slug, name: season.name },
    projects: slice.map((item) => serializeFollowedProjectItem(item, countsByProjectId)),
    page,
    pageSize,
    total,
    pages,
  };
}

async function getFollowerCountsMap(
  projectIds: string[],
  db: Pick<PrismaClient, "projectFollow">,
): Promise<Map<string, number>> {
  const countsByProjectId = new Map<string, number>();
  if (projectIds.length === 0) return countsByProjectId;

  const grouped = await db.projectFollow.groupBy({
    by: ["projectId"],
    where: { projectId: { in: projectIds } },
    _count: { _all: true },
  });
  for (const row of grouped) {
    countsByProjectId.set(row.projectId, row._count._all);
  }
  return countsByProjectId;
}

function serializeFollowedProjectItem(
  item: FollowedProjectItem,
  countsByProjectId: Map<string, number>,
): FollowedProjectApiItem {
  return {
    followId: item.followId,
    followedAt: item.followedAt.toISOString(),
    followed: true,
    followerCount: countsByProjectId.get(item.project.id) ?? 0,
    project: {
      id: item.project.id,
      slug: item.project.slug,
      name: item.project.name,
      description: item.project.description,
      techStack: item.project.techStack,
      difficulty: {
        beginner: item.project.difficultyEasy,
        intermediate: item.project.difficultyMedium,
        advanced: item.project.difficultyHard,
      },
      logoUrl: item.project.logoUrl,
      discordChannel: item.project.discordChannel,
      contributingUrl: item.project.contributingUrl,
      expectedMentors: item.project.expectedMentors,
      license: item.project.license,
      approvedAt: item.project.approvedAt ? item.project.approvedAt.toISOString() : null,
      repos: item.project.repos.map((repo) => ({
        id: repo.id,
        githubRepoId: repo.githubRepoId.toString(),
        fullName: `${repo.owner}/${repo.name}`,
        owner: repo.owner,
        name: repo.name,
        url: `https://github.com/${repo.owner}/${repo.name}`,
        trackingStatus: repo.trackingStatus,
      })),
    },
  };
}

export type FollowedDashboardSeason = {
  id: string;
  slug: string;
  name: string;
  scoringRules: unknown;
};

export type FollowedProjectsDashboardData = {
  hasActiveSeason: boolean;
  projects: FollowedProjectApiItem[];
  issues: DashboardIssueItem[];
};

const DEFAULT_DASHBOARD_ISSUE_LIMIT = 10;

/**
 * Loads an authenticated user's followed live projects in the active season along with
 * recent open program issues across those followed projects. Prefers unassigned open
 * issues first without silently excluding assigned ones, and avoids N+1 queries.
 */
export async function loadFollowedProjectsDashboard(
  userId: string,
  season: FollowedDashboardSeason | null,
  options: { issueLimit?: number } = {},
  db: FollowedProjectsDashboardDb,
): Promise<FollowedProjectsDashboardData> {
  if (!season) {
    return {
      hasActiveSeason: false,
      projects: [],
      issues: [],
    };
  }

  const followedItems = await listFollowedProjects(
    {
      userId,
      seasonId: season.id,
    },
    db,
  );

  if (followedItems.length === 0) {
    return {
      hasActiveSeason: true,
      projects: [],
      issues: [],
    };
  }

  const issueLimit = Math.max(1, Math.min(50, options.issueLimit ?? DEFAULT_DASHBOARD_ISSUE_LIMIT));
  const followedProjectIds = followedItems.map((item) => item.project.id);
  const baseIssueWhere = {
    state: "OPEN" as const,
    repo: activeProgramRepoWhere(season.id, {
      id: { in: followedProjectIds },
    }),
  };

  const [countsByProjectId, unassignedIssues] = await Promise.all([
    getFollowerCountsMap(followedProjectIds, db),
    db.programIssue.findMany({
      where: { ...baseIssueWhere, assigneeCount: 0 },
      orderBy: [{ githubCreatedAt: "desc" }, { id: "asc" }],
      take: issueLimit,
      select: PROGRAM_ISSUE_SELECT,
    }),
  ]);

  const remaining = issueLimit - unassignedIssues.length;
  const assignedIssues =
    remaining > 0
      ? await db.programIssue.findMany({
          where: { ...baseIssueWhere, assigneeCount: { gt: 0 } },
          orderBy: [{ githubCreatedAt: "desc" }, { id: "asc" }],
          take: remaining,
          select: PROGRAM_ISSUE_SELECT,
        })
      : [];

  const rules = resolveRules(season.scoringRules);

  return {
    hasActiveSeason: true,
    projects: followedItems.map((item) => serializeFollowedProjectItem(item, countsByProjectId)),
    issues: [...unassignedIssues, ...assignedIssues].map((issue) =>
      presentProgramIssue(issue, rules),
    ),
  };
}
