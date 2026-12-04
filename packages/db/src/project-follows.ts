import { prisma, type Prisma, type ProjectFollow, type PrismaClient } from "./index";

export type ProjectFollowDbClient = Pick<PrismaClient, "project" | "projectFollow">;

/**
 * Repos that count toward a live, publicly visible project: approved by organizers
 * and not removed.
 */
export const COUNTED_REPO_WHERE = {
  approval: "APPROVED",
  removedAt: null,
} satisfies Prisma.ProjectRepoWhereInput;

/**
 * Visibility filter for publicly listed projects: approved and backed by at least one
 * counted repository.
 */
export const LIVE_PROJECT_WHERE = {
  status: "APPROVED",
  repos: { some: COUNTED_REPO_WHERE },
} satisfies Prisma.ProjectWhereInput;

/** Builds a project visibility filter optionally scoped to a specific season. */
export function publicProjectWhere(seasonId?: string): Prisma.ProjectWhereInput {
  return seasonId ? { seasonId, ...LIVE_PROJECT_WHERE } : { ...LIVE_PROJECT_WHERE };
}

function projectRelationFilter(options: {
  seasonId?: string;
  includeNonLive?: boolean;
}): Prisma.ProjectWhereInput | undefined {
  const includeNonLive = options.includeNonLive ?? false;
  if (includeNonLive && !options.seasonId) return undefined;
  return {
    ...(options.seasonId ? { seasonId: options.seasonId } : {}),
    ...(includeNonLive ? {} : LIVE_PROJECT_WHERE),
  };
}

export type FollowProjectInput = {
  userId: string;
  projectId: string;
  seasonId?: string;
  requireLive?: boolean;
};

export type FollowProjectResult = {
  followed: boolean;
  created: boolean;
  projectFound: boolean;
  follow: ProjectFollow | null;
};

/**
 * Follows a project idempotently for `userId`. By default (`requireLive = true`), draft,
 * rejected, or otherwise non-live projects (and projects outside `seasonId` if provided)
 * are treated as unavailable and never followed.
 *
 * Uses `createMany(..., skipDuplicates: true)` (`ON CONFLICT DO NOTHING`) so repeated or
 * concurrent follows are safe even inside an active PostgreSQL transaction.
 */
export async function followProject(
  input: FollowProjectInput,
  client: ProjectFollowDbClient = prisma,
): Promise<FollowProjectResult> {
  const requireLive = input.requireLive ?? true;
  const project = await client.project.findFirst({
    where: {
      id: input.projectId,
      ...(input.seasonId ? { seasonId: input.seasonId } : {}),
      ...(requireLive ? LIVE_PROJECT_WHERE : {}),
    },
    select: { id: true },
  });

  if (!project) {
    return {
      followed: false,
      created: false,
      projectFound: false,
      follow: null,
    };
  }

  const key = {
    userId: input.userId,
    projectId: input.projectId,
  };

  const already = await client.projectFollow.findUnique({
    where: { userId_projectId: key },
  });
  if (already) {
    return {
      followed: true,
      created: false,
      projectFound: true,
      follow: already,
    };
  }

  const inserted = await client.projectFollow.createMany({
    data: [key],
    skipDuplicates: true,
  });

  const follow = await client.projectFollow.findUnique({
    where: { userId_projectId: key },
  });

  return {
    followed: follow !== null,
    created: inserted.count > 0 && follow !== null,
    projectFound: true,
    follow,
  };
}

export type UnfollowProjectInput = {
  userId: string;
  projectId: string;
};

export type UnfollowProjectResult = {
  followed: false;
  removed: boolean;
  removedCount: number;
};

/**
 * Unfollows a project idempotently for `userId`. Does not filter by live status or season
 * so users can always clean up follows for archived or later-unpublished projects.
 */
export async function unfollowProject(
  input: UnfollowProjectInput,
  client: ProjectFollowDbClient = prisma,
): Promise<UnfollowProjectResult> {
  const result = await client.projectFollow.deleteMany({
    where: {
      userId: input.userId,
      projectId: input.projectId,
    },
  });

  return {
    followed: false,
    removed: result.count > 0,
    removedCount: result.count,
  };
}

export type IsFollowingProjectInput = {
  userId: string;
  projectId: string;
  seasonId?: string;
  includeNonLive?: boolean;
};

/**
 * Returns whether `userId` follows `projectId`. By default excludes non-live projects
 * (`includeNonLive = false`) and applies explicit `seasonId` scoping when provided.
 */
export async function isFollowingProject(
  input: IsFollowingProjectInput,
  client: ProjectFollowDbClient = prisma,
): Promise<boolean> {
  const projectWhere = projectRelationFilter(input);
  const row = await client.projectFollow.findFirst({
    where: {
      userId: input.userId,
      projectId: input.projectId,
      ...(projectWhere ? { project: projectWhere } : {}),
    },
    select: { id: true },
  });
  return row !== null;
}

export type ListFollowedProjectsInput = {
  userId: string;
  seasonId?: string;
  includeNonLive?: boolean;
};

export type FollowedProjectRepo = {
  id: string;
  githubRepoId: bigint;
  owner: string;
  name: string;
  trackingStatus: string;
};

export type FollowedProjectSummary = {
  id: string;
  seasonId: string;
  slug: string;
  name: string;
  description: string;
  techStack: string[];
  difficultyEasy: number;
  difficultyMedium: number;
  difficultyHard: number;
  logoUrl: string | null;
  discordChannel: string | null;
  contributingUrl: string | null;
  expectedMentors: number;
  license: string;
  approvedAt: Date | null;
  repos: FollowedProjectRepo[];
};

export type FollowedProjectItem = {
  followId: string;
  followedAt: Date;
  project: FollowedProjectSummary;
};

/**
 * Lists projects followed by `userId`, ordered most recently followed first.
 * Excludes draft, rejected, and non-live projects by default and filters repositories to
 * counted (approved, non-removed) repos only.
 */
export async function listFollowedProjects(
  input: ListFollowedProjectsInput,
  client: ProjectFollowDbClient = prisma,
): Promise<FollowedProjectItem[]> {
  const projectWhere = projectRelationFilter(input);
  const rows = await client.projectFollow.findMany({
    where: {
      userId: input.userId,
      ...(projectWhere ? { project: projectWhere } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { projectId: "asc" }],
    select: {
      id: true,
      createdAt: true,
      project: {
        select: {
          id: true,
          seasonId: true,
          slug: true,
          name: true,
          description: true,
          techStack: true,
          difficultyEasy: true,
          difficultyMedium: true,
          difficultyHard: true,
          logoUrl: true,
          discordChannel: true,
          contributingUrl: true,
          expectedMentors: true,
          license: true,
          approvedAt: true,
          repos: {
            where: COUNTED_REPO_WHERE,
            orderBy: { createdAt: "asc" },
            select: {
              id: true,
              githubRepoId: true,
              owner: true,
              name: true,
              trackingStatus: true,
            },
          },
        },
      },
    },
  });

  return rows.map((row) => ({
    followId: row.id,
    followedAt: row.createdAt,
    project: row.project,
  }));
}

export type ProjectFollowerCountInput = {
  projectId: string;
  seasonId?: string;
  includeNonLive?: boolean;
};

/**
 * Returns the follower count for `projectId`. Returns 0 for draft, rejected, or
 * out-of-season projects by default (`includeNonLive = false`).
 */
export async function getProjectFollowerCount(
  input: ProjectFollowerCountInput,
  client: ProjectFollowDbClient = prisma,
): Promise<number> {
  const projectWhere = projectRelationFilter(input);
  return client.projectFollow.count({
    where: {
      projectId: input.projectId,
      ...(projectWhere ? { project: projectWhere } : {}),
    },
  });
}
