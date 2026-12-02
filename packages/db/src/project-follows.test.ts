import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Prisma, ProjectFollow, ProjectStatus, RepoApproval, RepoTrackingStatus } from "./index";
import {
  followProject,
  getProjectFollowerCount,
  isFollowingProject,
  listFollowedProjects,
  unfollowProject,
  type ProjectFollowDbClient,
} from "./project-follows";

type MemoryRepo = {
  id: string;
  projectId: string;
  githubRepoId: bigint;
  owner: string;
  name: string;
  approval: RepoApproval;
  trackingStatus: RepoTrackingStatus;
  removedAt: Date | null;
  createdAt: Date;
};

type MemoryProject = {
  id: string;
  seasonId: string;
  ownerId: string;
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
  status: ProjectStatus;
  approvedAt: Date | null;
};

function matchesRepoWhere(repo: MemoryRepo, where?: Prisma.ProjectRepoWhereInput): boolean {
  if (!where) return true;
  if (where.approval !== undefined && repo.approval !== where.approval) return false;
  if ("removedAt" in where && where.removedAt === null && repo.removedAt !== null) return false;
  return true;
}

function matchesProjectWhere(
  project: MemoryProject,
  repos: MemoryRepo[],
  where?: Prisma.ProjectWhereInput,
): boolean {
  if (!where) return true;
  if (where.id !== undefined && project.id !== where.id) return false;
  if (where.seasonId !== undefined && project.seasonId !== where.seasonId) return false;
  if (where.status !== undefined && project.status !== where.status) return false;
  if (where.repos?.some) {
    const projectRepos = repos.filter((r) => r.projectId === project.id);
    if (!projectRepos.some((r) => matchesRepoWhere(r, where.repos?.some))) return false;
  }
  return true;
}

function makeMemoryProjectFollowDb(seed?: {
  users?: string[];
  projects?: MemoryProject[];
  repos?: MemoryRepo[];
  follows?: ProjectFollow[];
}) {
  const users = new Set(seed?.users ?? ["user_1", "user_2"]);
  const projects: MemoryProject[] = (seed?.projects ?? []).map((p) => ({ ...p }));
  const repos: MemoryRepo[] = (seed?.repos ?? []).map((r) => ({ ...r }));
  const follows: ProjectFollow[] = (seed?.follows ?? []).map((f) => ({ ...f }));
  let seq = 0;

  const client = {
    project: {
      async findFirst(args: { where?: Prisma.ProjectWhereInput; select?: { id?: boolean } }) {
        const match = projects.find((p) => matchesProjectWhere(p, repos, args.where));
        return match ? { id: match.id } : null;
      },
    },
    projectFollow: {
      async createMany(args: {
        data: Array<{ userId: string; projectId: string }> | { userId: string; projectId: string };
        skipDuplicates?: boolean;
      }) {
        const items = Array.isArray(args.data) ? args.data : [args.data];
        let count = 0;
        for (const item of items) {
          if (!users.has(item.userId)) {
            throw Object.assign(new Error("Foreign key constraint failed on userId"), { code: "P2003" });
          }
          if (!projects.some((p) => p.id === item.projectId)) {
            throw Object.assign(new Error("Foreign key constraint failed on projectId"), {
              code: "P2003",
            });
          }
          const exists = follows.some(
            (f) => f.userId === item.userId && f.projectId === item.projectId,
          );
          if (exists) {
            if (args.skipDuplicates) continue;
            throw Object.assign(new Error("Unique constraint failed on [userId, projectId]"), {
              code: "P2002",
            });
          }
          follows.push({
            id: `pf_${++seq}`,
            userId: item.userId,
            projectId: item.projectId,
            createdAt: new Date(1_700_000_000_000 + seq * 1_000),
          });
          count += 1;
        }
        return { count };
      },
      async findUnique(args: {
        where: { userId_projectId: { userId: string; projectId: string } };
      }) {
        const found = follows.find(
          (f) =>
            f.userId === args.where.userId_projectId.userId &&
            f.projectId === args.where.userId_projectId.projectId,
        );
        return found ? { ...found } : null;
      },
      async findFirst(args: {
        where: {
          userId: string;
          projectId: string;
          project?: Prisma.ProjectWhereInput;
        };
      }) {
        const found = follows.find((f) => {
          if (f.userId !== args.where.userId || f.projectId !== args.where.projectId) {
            return false;
          }
          if (!args.where.project) return true;
          const project = projects.find((p) => p.id === f.projectId);
          return project ? matchesProjectWhere(project, repos, args.where.project) : false;
        });
        return found ? { id: found.id } : null;
      },
      async findMany(args: {
        where: { userId: string; project?: Prisma.ProjectWhereInput };
        select: {
          project: {
            select: {
              repos: { where: Prisma.ProjectRepoWhereInput };
            };
          };
        };
      }) {
        const repoWhere = args.where.project?.repos?.some ?? args.select.project.select.repos.where;
        return follows
          .filter((f) => {
            if (f.userId !== args.where.userId) return false;
            const project = projects.find((p) => p.id === f.projectId);
            return project ? matchesProjectWhere(project, repos, args.where.project) : false;
          })
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.projectId.localeCompare(b.projectId))
          .map((f) => {
            const project = projects.find((p) => p.id === f.projectId)!;
            const countedRepos = repos
              .filter((r) => r.projectId === project.id && matchesRepoWhere(r, repoWhere))
              .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
              .map((r) => ({
                id: r.id,
                githubRepoId: r.githubRepoId,
                owner: r.owner,
                name: r.name,
                trackingStatus: r.trackingStatus,
              }));
            return {
              id: f.id,
              createdAt: f.createdAt,
              project: {
                id: project.id,
                seasonId: project.seasonId,
                slug: project.slug,
                name: project.name,
                description: project.description,
                techStack: project.techStack,
                difficultyEasy: project.difficultyEasy,
                difficultyMedium: project.difficultyMedium,
                difficultyHard: project.difficultyHard,
                logoUrl: project.logoUrl,
                discordChannel: project.discordChannel,
                contributingUrl: project.contributingUrl,
                expectedMentors: project.expectedMentors,
                license: project.license,
                approvedAt: project.approvedAt,
                repos: countedRepos,
              },
            };
          });
      },
      async count(args: { where: { projectId: string; project?: Prisma.ProjectWhereInput } }) {
        return follows.filter((f) => {
          if (f.projectId !== args.where.projectId) return false;
          if (!args.where.project) return true;
          const project = projects.find((p) => p.id === f.projectId);
          return project ? matchesProjectWhere(project, repos, args.where.project) : false;
        }).length;
      },
      async deleteMany(args: { where: { userId: string; projectId: string } }) {
        let count = 0;
        for (let i = follows.length - 1; i >= 0; i--) {
          if (
            follows[i]!.userId === args.where.userId &&
            follows[i]!.projectId === args.where.projectId
          ) {
            follows.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
    },
  };

  function deleteUserCascade(userId: string) {
    users.delete(userId);
    for (let i = follows.length - 1; i >= 0; i--) {
      if (follows[i]!.userId === userId) follows.splice(i, 1);
    }
  }

  function deleteProjectCascade(projectId: string) {
    for (let i = projects.length - 1; i >= 0; i--) {
      if (projects[i]!.id === projectId) projects.splice(i, 1);
    }
    for (let i = follows.length - 1; i >= 0; i--) {
      if (follows[i]!.projectId === projectId) follows.splice(i, 1);
    }
  }

  return {
    follows,
    projects,
    repos,
    deleteUserCascade,
    deleteProjectCascade,
    client: client as unknown as ProjectFollowDbClient,
  };
}

function makeProject(overrides: Partial<MemoryProject> = {}): MemoryProject {
  return {
    id: "proj_live",
    seasonId: "season_active",
    ownerId: "owner_1",
    slug: "mergio-core",
    name: "Mergio Core",
    description: "Core repository",
    techStack: ["TypeScript"],
    difficultyEasy: 40,
    difficultyMedium: 40,
    difficultyHard: 20,
    logoUrl: null,
    discordChannel: "#mergio",
    contributingUrl: "https://example.com/contributing",
    expectedMentors: 2,
    license: "MIT",
    status: "APPROVED",
    approvedAt: new Date("2026-11-20T00:00:00.000Z"),
    ...overrides,
  };
}

function makeRepo(overrides: Partial<MemoryRepo> = {}): MemoryRepo {
  return {
    id: "repo_1",
    projectId: "proj_live",
    githubRepoId: 1001n,
    owner: "mergio-org",
    name: "core",
    approval: "APPROVED",
    trackingStatus: "ACTIVE",
    removedAt: null,
    createdAt: new Date("2026-11-20T00:00:00.000Z"),
    ...overrides,
  };
}

describe("ProjectFollow database helpers", () => {
  test("follows a live project once and handles repeated follows without duplicates", async () => {
    const db = makeMemoryProjectFollowDb({
      users: ["user_1", "user_2"],
      projects: [makeProject()],
      repos: [makeRepo()],
    });

    const first = await followProject({ userId: "user_1", projectId: "proj_live" }, db.client);
    const second = await followProject({ userId: "user_1", projectId: "proj_live" }, db.client);

    assert.equal(first.projectFound, true);
    assert.equal(first.followed, true);
    assert.equal(first.created, true);
    assert.equal(first.follow?.userId, "user_1");
    assert.equal(first.follow?.projectId, "proj_live");

    assert.equal(second.projectFound, true);
    assert.equal(second.followed, true);
    assert.equal(second.created, false);
    assert.equal(second.follow?.id, first.follow?.id);
    assert.equal(db.follows.length, 1);
  });

  test("unfollows idempotently on first and repeated calls", async () => {
    const db = makeMemoryProjectFollowDb({
      users: ["user_1"],
      projects: [makeProject()],
      repos: [makeRepo()],
    });

    await followProject({ userId: "user_1", projectId: "proj_live" }, db.client);
    const firstUnfollow = await unfollowProject(
      { userId: "user_1", projectId: "proj_live" },
      db.client,
    );
    const secondUnfollow = await unfollowProject(
      { userId: "user_1", projectId: "proj_live" },
      db.client,
    );

    assert.deepEqual(firstUnfollow, { followed: false, removed: true, removedCount: 1 });
    assert.deepEqual(secondUnfollow, { followed: false, removed: false, removedCount: 0 });
    assert.equal(db.follows.length, 0);
  });

  test("checks follow status and computes follower counts accurately across users", async () => {
    const db = makeMemoryProjectFollowDb({
      users: ["user_1", "user_2", "user_3"],
      projects: [makeProject()],
      repos: [makeRepo()],
    });

    assert.equal(
      await isFollowingProject({ userId: "user_1", projectId: "proj_live" }, db.client),
      false,
    );
    assert.equal(
      await getProjectFollowerCount({ projectId: "proj_live" }, db.client),
      0,
    );

    await followProject({ userId: "user_1", projectId: "proj_live" }, db.client);
    await followProject({ userId: "user_2", projectId: "proj_live" }, db.client);
    await followProject({ userId: "user_2", projectId: "proj_live" }, db.client);

    assert.equal(
      await isFollowingProject({ userId: "user_1", projectId: "proj_live" }, db.client),
      true,
    );
    assert.equal(
      await isFollowingProject({ userId: "user_3", projectId: "proj_live" }, db.client),
      false,
    );
    assert.equal(
      await getProjectFollowerCount({ projectId: "proj_live" }, db.client),
      2,
    );

    await unfollowProject({ userId: "user_1", projectId: "proj_live" }, db.client);
    assert.equal(
      await isFollowingProject({ userId: "user_1", projectId: "proj_live" }, db.client),
      false,
    );
    assert.equal(
      await getProjectFollowerCount({ projectId: "proj_live" }, db.client),
      1,
    );
  });

  test("blocks non-live projects and filters unapproved or removed repos from followed listings", async () => {
    const db = makeMemoryProjectFollowDb({
      users: ["user_1"],
      projects: [
        makeProject({ id: "proj_live", slug: "live-proj", status: "APPROVED" }),
        makeProject({ id: "proj_draft", slug: "draft-proj", status: "DRAFT" }),
        makeProject({ id: "proj_rejected", slug: "rejected-proj", status: "REJECTED" }),
        makeProject({ id: "proj_no_repo", slug: "no-repo-proj", status: "APPROVED" }),
      ],
      repos: [
        makeRepo({ id: "repo_live_ok", projectId: "proj_live", name: "ok-repo", approval: "APPROVED" }),
        makeRepo({
          id: "repo_live_pending",
          projectId: "proj_live",
          name: "pending-repo",
          approval: "PENDING",
        }),
        makeRepo({
          id: "repo_live_removed",
          projectId: "proj_live",
          name: "removed-repo",
          approval: "APPROVED",
          removedAt: new Date("2026-11-25T00:00:00.000Z"),
        }),
        makeRepo({
          id: "repo_draft_ok",
          projectId: "proj_draft",
          name: "draft-repo",
          approval: "APPROVED",
        }),
        makeRepo({
          id: "repo_unapproved",
          projectId: "proj_no_repo",
          name: "unapproved-repo",
          approval: "PENDING",
        }),
      ],
    });

    for (const nonLiveId of ["proj_draft", "proj_rejected", "proj_no_repo"]) {
      const attempt = await followProject({ userId: "user_1", projectId: nonLiveId }, db.client);
      assert.equal(attempt.projectFound, false);
      assert.equal(attempt.followed, false);
      assert.equal(attempt.created, false);
    }

    // Even if a follow existed before a project lost live status, public helpers hide it.
    db.follows.push({
      id: "pf_stale_draft",
      userId: "user_1",
      projectId: "proj_no_repo",
      createdAt: new Date("2026-11-21T00:00:00.000Z"),
    });

    await followProject({ userId: "user_1", projectId: "proj_live" }, db.client);

    assert.equal(
      await isFollowingProject({ userId: "user_1", projectId: "proj_no_repo" }, db.client),
      false,
    );
    assert.equal(
      await getProjectFollowerCount({ projectId: "proj_no_repo" }, db.client),
      0,
    );

    const listed = await listFollowedProjects({ userId: "user_1" }, db.client);
    assert.equal(listed.length, 1);
    assert.equal(listed[0]?.project.id, "proj_live");
    assert.deepEqual(
      listed[0]?.project.repos.map((r) => r.name),
      ["ok-repo"],
    );

    // Unfollow still cleans up stale follows on projects that later turned non-live.
    const cleanup = await unfollowProject(
      { userId: "user_1", projectId: "proj_no_repo" },
      db.client,
    );
    assert.equal(cleanup.removed, true);
  });

  test("enforces explicit seasonId filtering across follow, status, listing, and counts", async () => {
    const db = makeMemoryProjectFollowDb({
      users: ["user_1"],
      projects: [
        makeProject({ id: "proj_s1", seasonId: "season_1", slug: "s1-proj" }),
        makeProject({ id: "proj_s2", seasonId: "season_2", slug: "s2-proj" }),
      ],
      repos: [
        makeRepo({ id: "repo_s1", projectId: "proj_s1" }),
        makeRepo({ id: "repo_s2", projectId: "proj_s2" }),
      ],
    });

    const wrongSeason = await followProject(
      { userId: "user_1", projectId: "proj_s1", seasonId: "season_2" },
      db.client,
    );
    assert.equal(wrongSeason.projectFound, false);
    assert.equal(wrongSeason.followed, false);

    await followProject({ userId: "user_1", projectId: "proj_s1", seasonId: "season_1" }, db.client);
    await followProject({ userId: "user_1", projectId: "proj_s2", seasonId: "season_2" }, db.client);

    assert.equal(
      await isFollowingProject(
        { userId: "user_1", projectId: "proj_s1", seasonId: "season_2" },
        db.client,
      ),
      false,
    );
    assert.equal(
      await isFollowingProject(
        { userId: "user_1", projectId: "proj_s1", seasonId: "season_1" },
        db.client,
      ),
      true,
    );
    assert.equal(
      await getProjectFollowerCount({ projectId: "proj_s1", seasonId: "season_2" }, db.client),
      0,
    );
    assert.equal(
      await getProjectFollowerCount({ projectId: "proj_s1", seasonId: "season_1" }, db.client),
      1,
    );

    const season2List = await listFollowedProjects(
      { userId: "user_1", seasonId: "season_2" },
      db.client,
    );
    assert.deepEqual(
      season2List.map((item) => item.project.id),
      ["proj_s2"],
    );
  });

  test("removes follow records when a user or project is deleted (cascade semantics)", async () => {
    const db = makeMemoryProjectFollowDb({
      users: ["user_1", "user_2"],
      projects: [
        makeProject({ id: "proj_1", slug: "proj-1" }),
        makeProject({ id: "proj_2", slug: "proj-2" }),
      ],
      repos: [
        makeRepo({ id: "repo_1", projectId: "proj_1" }),
        makeRepo({ id: "repo_2", projectId: "proj_2" }),
      ],
    });

    await followProject({ userId: "user_1", projectId: "proj_1" }, db.client);
    await followProject({ userId: "user_1", projectId: "proj_2" }, db.client);
    await followProject({ userId: "user_2", projectId: "proj_1" }, db.client);

    db.deleteUserCascade("user_1");
    assert.equal(await getProjectFollowerCount({ projectId: "proj_1" }, db.client), 1);
    assert.equal(await getProjectFollowerCount({ projectId: "proj_2" }, db.client), 0);

    db.deleteProjectCascade("proj_1");
    assert.equal(db.follows.length, 0);
  });
});
