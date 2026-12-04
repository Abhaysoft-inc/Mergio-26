import assert from "node:assert/strict";
import { describe, test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  IssueState,
  Prisma,
  PrLevel,
  ProjectFollow,
  ProjectStatus,
  RepoApproval,
  RepoTrackingStatus,
} from "@repo/db";
import { safeExternalIssueUrl } from "./issues";
import {
  followProjectByRef,
  listUserFollowedProjects,
  loadFollowedProjectsDashboard,
  parseFollowedProjectsQuery,
  unfollowProjectByRef,
  type FollowedProjectsDashboardDb,
  type ProjectFollowServiceDb,
} from "./project-follows-service";

(globalThis as { React?: typeof React }).React = React;
const { IssueRow } = await import("../components/dashboard/issue-row");

type MemorySeason = {
  id: string;
  slug: string;
  name: string;
  isActive: boolean;
  createdAt: Date;
};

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
  createdAt: Date;
};

type MemoryIssue = {
  id: string;
  repoId: string;
  number: number;
  title: string;
  url: string;
  state: IssueState;
  labels: string[];
  level: PrLevel | null;
  assigneeCount: number;
  githubCreatedAt: Date;
};

function matchesRepoWhere(repo: MemoryRepo, where?: Prisma.ProjectRepoWhereInput): boolean {
  if (!where) return true;
  if (where.approval !== undefined && repo.approval !== where.approval) return false;
  if (where.trackingStatus !== undefined && repo.trackingStatus !== where.trackingStatus) {
    return false;
  }
  if ("removedAt" in where && where.removedAt === null && repo.removedAt !== null) return false;
  return true;
}

function matchesProjectWhere(
  project: MemoryProject,
  repos: MemoryRepo[],
  follows: ProjectFollow[],
  where?: Prisma.ProjectWhereInput,
): boolean {
  if (!where) return true;
  if (where.id !== undefined) {
    if (typeof where.id === "string" && project.id !== where.id) return false;
    if (typeof where.id === "object" && where.id !== null && "in" in where.id) {
      const allowed = (where.id as { in: string[] }).in;
      if (!allowed.includes(project.id)) return false;
    }
  }
  if (where.seasonId !== undefined && project.seasonId !== where.seasonId) return false;
  if (where.slug !== undefined && project.slug !== where.slug) return false;
  if (where.status !== undefined && project.status !== where.status) return false;
  if (where.OR) {
    const anyMatch = where.OR.some((clause) => matchesProjectWhere(project, repos, follows, clause));
    if (!anyMatch) return false;
  }
  if (where.repos?.some) {
    const projectRepos = repos.filter((r) => r.projectId === project.id);
    if (!projectRepos.some((r) => matchesRepoWhere(r, where.repos?.some))) return false;
  }
  if (where.follows?.some) {
    const followWhere = where.follows.some;
    const projectFollows = follows.filter((f) => f.projectId === project.id);
    if (
      !projectFollows.some(
        (f) => followWhere.userId === undefined || f.userId === followWhere.userId,
      )
    ) {
      return false;
    }
  }
  return true;
}

function makeInMemoryServiceDb(seed: {
  seasons: MemorySeason[];
  projects: MemoryProject[];
  repos: MemoryRepo[];
  follows?: ProjectFollow[];
  issues?: MemoryIssue[];
}) {
  const seasons = seed.seasons.map((s) => ({ ...s }));
  const projects = seed.projects.map((p) => ({ ...p }));
  const repos = seed.repos.map((r) => ({ ...r }));
  const follows: ProjectFollow[] = (seed.follows ?? []).map((f) => ({ ...f }));
  const issues: MemoryIssue[] = (seed.issues ?? []).map((i) => ({ ...i }));
  let seq = 0;
  let followGroupByCalls = 0;
  let issueFindManyCalls = 0;

  const db = {
    season: {
      async findFirst(args: { where?: { isActive?: boolean } }) {
        const matched = seasons
          .filter((s) => (args.where?.isActive !== undefined ? s.isActive === args.where.isActive : true))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const first = matched[0];
        return first ? { id: first.id, slug: first.slug, name: first.name } : null;
      },
    },
    project: {
      async findFirst(args: { where?: Prisma.ProjectWhereInput }) {
        const match = projects.find((p) => matchesProjectWhere(p, repos, follows, args.where));
        if (!match) return null;
        return {
          ...match,
          repos: repos
            .filter((r) => r.projectId === match.id && matchesRepoWhere(r, { approval: "APPROVED", removedAt: null }))
            .map((r) => ({ id: r.id })),
        };
      },
      async findMany(args: { where?: Prisma.ProjectWhereInput; take?: number }) {
        const matched = projects
          .filter((p) => matchesProjectWhere(p, repos, follows, args.where))
          .slice(0, args.take ?? projects.length);
        return matched.map((match) => ({
          ...match,
          repos: repos
            .filter((r) => r.projectId === match.id && matchesRepoWhere(r, { approval: "APPROVED", removedAt: null }))
            .map((r) => ({ id: r.id })),
        }));
      },
    },
    projectFollow: {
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
      async createMany(args: {
        data: Array<{ userId: string; projectId: string }> | { userId: string; projectId: string };
        skipDuplicates?: boolean;
      }) {
        const items = Array.isArray(args.data) ? args.data : [args.data];
        let count = 0;
        for (const item of items) {
          if (follows.some((f) => f.userId === item.userId && f.projectId === item.projectId)) {
            if (args.skipDuplicates) continue;
            throw Object.assign(new Error("Duplicate"), { code: "P2002" });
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
      async findFirst(args: {
        where: { userId: string; projectId: string; project?: Prisma.ProjectWhereInput };
      }) {
        const found = follows.find((f) => {
          if (f.userId !== args.where.userId || f.projectId !== args.where.projectId) return false;
          if (!args.where.project) return true;
          const p = projects.find((proj) => proj.id === f.projectId);
          return p ? matchesProjectWhere(p, repos, follows, args.where.project) : false;
        });
        return found ? { id: found.id } : null;
      },
      async findMany(args: {
        where: { userId: string; project?: Prisma.ProjectWhereInput };
        select: { project: { select: { repos: { where: Prisma.ProjectRepoWhereInput } } } };
      }) {
        const repoWhere = args.where.project?.repos?.some ?? args.select.project.select.repos.where;
        return follows
          .filter((f) => {
            if (f.userId !== args.where.userId) return false;
            if (!args.where.project) return true;
            const p = projects.find((proj) => proj.id === f.projectId);
            return p ? matchesProjectWhere(p, repos, follows, args.where.project) : false;
          })
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || a.projectId.localeCompare(b.projectId))
          .map((f) => {
            const p = projects.find((proj) => proj.id === f.projectId)!;
            return {
              id: f.id,
              createdAt: f.createdAt,
              project: {
                id: p.id,
                seasonId: p.seasonId,
                slug: p.slug,
                name: p.name,
                description: p.description,
                techStack: p.techStack,
                difficultyEasy: p.difficultyEasy,
                difficultyMedium: p.difficultyMedium,
                difficultyHard: p.difficultyHard,
                logoUrl: p.logoUrl,
                discordChannel: p.discordChannel,
                contributingUrl: p.contributingUrl,
                expectedMentors: p.expectedMentors,
                license: p.license,
                approvedAt: p.approvedAt,
                repos: repos
                  .filter((r) => r.projectId === p.id && matchesRepoWhere(r, repoWhere))
                  .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
                  .map((r) => ({
                    id: r.id,
                    githubRepoId: r.githubRepoId,
                    owner: r.owner,
                    name: r.name,
                    trackingStatus: r.trackingStatus,
                  })),
              },
            };
          });
      },
      async count(args: { where: { projectId: string; project?: Prisma.ProjectWhereInput } }) {
        return follows.filter((f) => {
          if (f.projectId !== args.where.projectId) return false;
          if (!args.where.project) return true;
          const p = projects.find((proj) => proj.id === f.projectId);
          return p ? matchesProjectWhere(p, repos, follows, args.where.project) : false;
        }).length;
      },
      async groupBy(args: { where: { projectId: { in: string[] } } }) {
        followGroupByCalls += 1;
        const counts = new Map<string, number>();
        for (const f of follows) {
          if (!args.where.projectId.in.includes(f.projectId)) continue;
          counts.set(f.projectId, (counts.get(f.projectId) ?? 0) + 1);
        }
        return [...counts.entries()].map(([projectId, count]) => ({
          projectId,
          _count: { _all: count },
        }));
      },
      async deleteMany(args: { where: { userId: string; projectId: string } }) {
        let count = 0;
        for (let i = follows.length - 1; i >= 0; i--) {
          if (follows[i]!.userId === args.where.userId && follows[i]!.projectId === args.where.projectId) {
            follows.splice(i, 1);
            count += 1;
          }
        }
        return { count };
      },
    },
    programIssue: {
      async findMany(args: {
        where?: {
          state?: IssueState;
          assigneeCount?: number | { gt: number };
          repo?: Prisma.ProjectRepoWhereInput & { project?: Prisma.ProjectWhereInput };
        };
        take?: number;
      }) {
        issueFindManyCalls += 1;
        return issues
          .filter((issue) => {
            if (args.where?.state !== undefined && issue.state !== args.where.state) return false;
            if (args.where?.assigneeCount !== undefined) {
              if (typeof args.where.assigneeCount === "number") {
                if (issue.assigneeCount !== args.where.assigneeCount) return false;
              } else if (
                typeof args.where.assigneeCount === "object" &&
                "gt" in args.where.assigneeCount &&
                !(issue.assigneeCount > args.where.assigneeCount.gt)
              ) {
                return false;
              }
            }
            const repo = repos.find((r) => r.id === issue.repoId);
            if (!repo) return false;
            if (args.where?.repo && !matchesRepoWhere(repo, args.where.repo)) return false;
            const project = projects.find((p) => p.id === repo.projectId);
            if (!project) return false;
            if (
              args.where?.repo?.project &&
              !matchesProjectWhere(project, repos, follows, args.where.repo.project)
            ) {
              return false;
            }
            return true;
          })
          .sort(
            (a, b) =>
              b.githubCreatedAt.getTime() - a.githubCreatedAt.getTime() || a.id.localeCompare(b.id),
          )
          .slice(0, args.take ?? issues.length)
          .map((issue) => {
            const repo = repos.find((r) => r.id === issue.repoId)!;
            const project = projects.find((p) => p.id === repo.projectId)!;
            return {
              id: issue.id,
              number: issue.number,
              title: issue.title,
              url: issue.url,
              level: issue.level,
              labels: issue.labels,
              assigneeCount: issue.assigneeCount,
              githubCreatedAt: issue.githubCreatedAt,
              repo: {
                owner: repo.owner,
                name: repo.name,
                project: {
                  slug: project.slug,
                  name: project.name,
                },
              },
            };
          });
      },
    },
  };

  return {
    seasons,
    projects,
    repos,
    follows,
    issues,
    getQueryCounts: () => ({ followGroupByCalls, issueFindManyCalls }),
    db: db as unknown as FollowedProjectsDashboardDb & ProjectFollowServiceDb,
  };
}

function makeSeed() {
  return {
    seasons: [
      {
        id: "season_old",
        slug: "2025",
        name: "Mergio 2025",
        isActive: false,
        createdAt: new Date("2025-11-01T00:00:00Z"),
      },
      {
        id: "season_active",
        slug: "2026",
        name: "Mergio 2026",
        isActive: true,
        createdAt: new Date("2026-11-01T00:00:00Z"),
      },
    ],
    projects: [
      {
        id: "proj_alpha",
        seasonId: "season_active",
        slug: "alpha-kit",
        name: "Alpha Kit",
        description: "Alpha description",
        techStack: ["TypeScript", "Next.js"],
        difficultyEasy: 50,
        difficultyMedium: 30,
        difficultyHard: 20,
        logoUrl: null,
        discordChannel: "#alpha",
        contributingUrl: "https://example.com/alpha",
        expectedMentors: 2,
        license: "MIT",
        status: "APPROVED" as const,
        approvedAt: new Date("2026-11-10T00:00:00Z"),
        createdAt: new Date("2026-11-05T00:00:00Z"),
      },
      {
        id: "proj_beta",
        seasonId: "season_active",
        slug: "beta-engine",
        name: "Beta Engine",
        description: "Beta description",
        techStack: ["Rust"],
        difficultyEasy: 20,
        difficultyMedium: 50,
        difficultyHard: 30,
        logoUrl: "https://example.com/beta.png",
        discordChannel: null,
        contributingUrl: null,
        expectedMentors: 1,
        license: "Apache-2.0",
        status: "APPROVED" as const,
        approvedAt: new Date("2026-11-12T00:00:00Z"),
        createdAt: new Date("2026-11-06T00:00:00Z"),
      },
      {
        id: "proj_draft",
        seasonId: "season_active",
        slug: "secret-draft",
        name: "Secret Draft",
        description: "Draft",
        techStack: ["Go"],
        difficultyEasy: 100,
        difficultyMedium: 0,
        difficultyHard: 0,
        logoUrl: null,
        discordChannel: null,
        contributingUrl: null,
        expectedMentors: 0,
        license: "MIT",
        status: "DRAFT" as const,
        approvedAt: null,
        createdAt: new Date("2026-11-07T00:00:00Z"),
      },
      {
        id: "proj_rejected",
        seasonId: "season_active",
        slug: "rejected-app",
        name: "Rejected App",
        description: "Rejected",
        techStack: ["Python"],
        difficultyEasy: 100,
        difficultyMedium: 0,
        difficultyHard: 0,
        logoUrl: null,
        discordChannel: null,
        contributingUrl: null,
        expectedMentors: 0,
        license: "MIT",
        status: "REJECTED" as const,
        approvedAt: null,
        createdAt: new Date("2026-11-08T00:00:00Z"),
      },
      {
        id: "proj_no_live_repo",
        seasonId: "season_active",
        slug: "pending-repo-proj",
        name: "Pending Repo Project",
        description: "No approved repo",
        techStack: ["Rust"],
        difficultyEasy: 50,
        difficultyMedium: 50,
        difficultyHard: 0,
        logoUrl: null,
        discordChannel: null,
        contributingUrl: null,
        expectedMentors: 1,
        license: "MIT",
        status: "APPROVED" as const,
        approvedAt: new Date("2026-11-11T00:00:00Z"),
        createdAt: new Date("2026-11-09T00:00:00Z"),
      },
      {
        id: "proj_archived",
        seasonId: "season_old",
        slug: "legacy-kit",
        name: "Legacy Kit",
        description: "Old season",
        techStack: ["TypeScript"],
        difficultyEasy: 50,
        difficultyMedium: 50,
        difficultyHard: 0,
        logoUrl: null,
        discordChannel: null,
        contributingUrl: null,
        expectedMentors: 1,
        license: "MIT",
        status: "APPROVED" as const,
        approvedAt: new Date("2025-11-10T00:00:00Z"),
        createdAt: new Date("2025-11-02T00:00:00Z"),
      },
    ],
    repos: [
      {
        id: "repo_alpha_1",
        projectId: "proj_alpha",
        githubRepoId: 101n,
        owner: "org",
        name: "alpha",
        approval: "APPROVED" as const,
        trackingStatus: "ACTIVE" as const,
        removedAt: null,
        createdAt: new Date("2026-11-05T00:00:00Z"),
      },
      {
        id: "repo_alpha_pending",
        projectId: "proj_alpha",
        githubRepoId: 102n,
        owner: "org",
        name: "alpha-pending",
        approval: "PENDING" as const,
        trackingStatus: "NOT_INSTALLED" as const,
        removedAt: null,
        createdAt: new Date("2026-11-06T00:00:00Z"),
      },
      {
        id: "repo_beta_1",
        projectId: "proj_beta",
        githubRepoId: 201n,
        owner: "org",
        name: "beta",
        approval: "APPROVED" as const,
        trackingStatus: "ACTIVE" as const,
        removedAt: null,
        createdAt: new Date("2026-11-06T00:00:00Z"),
      },
      {
        id: "repo_draft_1",
        projectId: "proj_draft",
        githubRepoId: 301n,
        owner: "org",
        name: "draft",
        approval: "APPROVED" as const,
        trackingStatus: "ACTIVE" as const,
        removedAt: null,
        createdAt: new Date("2026-11-07T00:00:00Z"),
      },
      {
        id: "repo_pending_only",
        projectId: "proj_no_live_repo",
        githubRepoId: 401n,
        owner: "org",
        name: "pending-only",
        approval: "PENDING" as const,
        trackingStatus: "NOT_INSTALLED" as const,
        removedAt: null,
        createdAt: new Date("2026-11-09T00:00:00Z"),
      },
      {
        id: "repo_archived_1",
        projectId: "proj_archived",
        githubRepoId: 501n,
        owner: "org",
        name: "legacy",
        approval: "APPROVED" as const,
        trackingStatus: "ACTIVE" as const,
        removedAt: null,
        createdAt: new Date("2025-11-02T00:00:00Z"),
      },
    ],
  };
}

describe("ProjectFollow API service layer", () => {
  test("follows and unfollows by id and slug idempotently with accurate follower counts", async () => {
    const store = makeInMemoryServiceDb(makeSeed());

    const byId = await followProjectByRef("user_a", "proj_alpha", store.db);
    assert.equal(byId.ok, true);
    if (!byId.ok) return;
    assert.deepEqual(byId.data, {
      followed: true,
      created: true,
      projectId: "proj_alpha",
      slug: "alpha-kit",
      followerCount: 1,
    });

    // Repeated follow by slug hits the same project without duplicate rows
    const repeatBySlug = await followProjectByRef("user_a", "alpha-kit", store.db);
    assert.equal(repeatBySlug.ok, true);
    if (!repeatBySlug.ok) return;
    assert.deepEqual(repeatBySlug.data, {
      followed: true,
      created: false,
      projectId: "proj_alpha",
      slug: "alpha-kit",
      followerCount: 1,
    });

    const userBFollow = await followProjectByRef("user_b", "alpha-kit", store.db);
    assert.equal(userBFollow.ok, true);
    if (!userBFollow.ok) return;
    assert.equal(userBFollow.data.followerCount, 2);

    const firstUnfollow = await unfollowProjectByRef("user_a", "alpha-kit", store.db);
    assert.equal(firstUnfollow.ok, true);
    if (!firstUnfollow.ok) return;
    assert.deepEqual(firstUnfollow.data, {
      followed: false,
      removed: true,
      projectId: "proj_alpha",
      slug: "alpha-kit",
      followerCount: 1,
    });

    const repeatUnfollow = await unfollowProjectByRef("user_a", "proj_alpha", store.db);
    assert.equal(repeatUnfollow.ok, true);
    if (!repeatUnfollow.ok) return;
    assert.deepEqual(repeatUnfollow.data, {
      followed: false,
      removed: false,
      projectId: "proj_alpha",
      slug: "alpha-kit",
      followerCount: 1,
    });
  });

  test("protects draft, rejected, non-live, and past-season projects from following", async () => {
    const store = makeInMemoryServiceDb(makeSeed());

    for (const ref of [
      "proj_draft",
      "secret-draft",
      "proj_rejected",
      "rejected-app",
      "proj_no_live_repo",
      "pending-repo-proj",
      "proj_archived",
      "legacy-kit",
      "does-not-exist",
      "   ",
    ]) {
      const res = await followProjectByRef("user_a", ref, store.db);
      assert.equal(res.ok, false, `Expected 404 for ${ref}`);
      if (!res.ok) assert.equal(res.status, 404);
    }

    // Unfollowing a draft the user never followed also returns 404
    const draftUnfollow = await unfollowProjectByRef("user_a", "proj_draft", store.db);
    assert.equal(draftUnfollow.ok, false);
    if (!draftUnfollow.ok) assert.equal(draftUnfollow.status, 404);
  });

  test("allows idempotent unfollowing of archived and later-unpublished projects", async () => {
    const store = makeInMemoryServiceDb({
      ...makeSeed(),
      follows: [
        {
          id: "pf_archived",
          userId: "user_a",
          projectId: "proj_archived",
          createdAt: new Date("2025-11-15T00:00:00Z"),
        },
        {
          id: "pf_unpublished",
          userId: "user_a",
          projectId: "proj_no_live_repo",
          createdAt: new Date("2026-11-15T00:00:00Z"),
        },
      ],
    });

    // Archived project can be unfollowed repeatedly by ID
    const arch1 = await unfollowProjectByRef("user_a", "proj_archived", store.db);
    assert.equal(arch1.ok, true);
    if (!arch1.ok) return;
    assert.equal(arch1.data.followed, false);
    assert.equal(arch1.data.removed, true);
    assert.equal(arch1.data.followerCount, 0);

    const arch2 = await unfollowProjectByRef("user_a", "proj_archived", store.db);
    assert.equal(arch2.ok, true);
    if (!arch2.ok) return;
    assert.equal(arch2.data.followed, false);
    assert.equal(arch2.data.removed, false);

    // Previously approved unpublished project can be unfollowed repeatedly by ID or active-season slug
    const unpub1 = await unfollowProjectByRef("user_a", "pending-repo-proj", store.db);
    assert.equal(unpub1.ok, true);
    if (!unpub1.ok) return;
    assert.equal(unpub1.data.removed, true);

    const unpub2 = await unfollowProjectByRef("user_a", "proj_no_live_repo", store.db);
    assert.equal(unpub2.ok, true);
    if (!unpub2.ok) return;
    assert.equal(unpub2.data.removed, false);
  });

  test("rejects cross-season archived slug unfollow and prevents accidental unfollows across seasons", async () => {
    const seed = makeSeed();
    const store = makeInMemoryServiceDb({
      ...seed,
      projects: [
        ...seed.projects,
        // Archived approved project sharing a slug with an active-season draft project
        {
          id: "proj_archived_shadowed",
          seasonId: "season_old",
          slug: "secret-draft",
          name: "Old Secret",
          description: "Archived",
          techStack: ["Go"],
          difficultyEasy: 100,
          difficultyMedium: 0,
          difficultyHard: 0,
          logoUrl: null,
          discordChannel: null,
          contributingUrl: null,
          expectedMentors: 0,
          license: "MIT",
          status: "APPROVED",
          approvedAt: new Date("2025-11-10T00:00:00Z"),
          createdAt: new Date("2025-11-03T00:00:00Z"),
        },
        // Archived previously-approved but later rejected/unpublished project
        {
          id: "proj_archived_unpub",
          seasonId: "season_old",
          slug: "archived-unpub",
          name: "Archived Unpub",
          description: "Previously approved, later rejected",
          techStack: ["Rust"],
          difficultyEasy: 100,
          difficultyMedium: 0,
          difficultyHard: 0,
          logoUrl: null,
          discordChannel: null,
          contributingUrl: null,
          expectedMentors: 0,
          license: "MIT",
          status: "REJECTED",
          approvedAt: new Date("2025-11-11T00:00:00Z"),
          createdAt: new Date("2025-11-04T00:00:00Z"),
        },
        // Archived approved project sharing the active-season slug "alpha-kit"
        {
          id: "proj_archived_alpha",
          seasonId: "season_old",
          slug: "alpha-kit",
          name: "Old Alpha Kit",
          description: "Prior season alpha",
          techStack: ["TypeScript"],
          difficultyEasy: 100,
          difficultyMedium: 0,
          difficultyHard: 0,
          logoUrl: null,
          discordChannel: null,
          contributingUrl: null,
          expectedMentors: 1,
          license: "MIT",
          status: "APPROVED",
          approvedAt: new Date("2025-11-12T00:00:00Z"),
          createdAt: new Date("2025-11-05T00:00:00Z"),
        },
      ],
      follows: [
        {
          id: "pf_old_legacy",
          userId: "user_a",
          projectId: "proj_archived",
          createdAt: new Date("2025-11-15T00:00:00Z"),
        },
        {
          id: "pf_old_shadowed",
          userId: "user_a",
          projectId: "proj_archived_shadowed",
          createdAt: new Date("2025-11-16T00:00:00Z"),
        },
        {
          id: "pf_old_unpub",
          userId: "user_a",
          projectId: "proj_archived_unpub",
          createdAt: new Date("2025-11-17T00:00:00Z"),
        },
        {
          id: "pf_old_alpha",
          userId: "user_a",
          projectId: "proj_archived_alpha",
          createdAt: new Date("2025-11-18T00:00:00Z"),
        },
      ],
    });

    // Archived project cannot be resolved by cross-season slug; follow row stays intact
    const byArchivedSlug = await unfollowProjectByRef("user_a", "legacy-kit", store.db);
    assert.equal(byArchivedSlug.ok, false);
    if (!byArchivedSlug.ok) assert.equal(byArchivedSlug.status, 404);
    assert.equal(
      store.follows.some((f) => f.userId === "user_a" && f.projectId === "proj_archived"),
      true,
    );

    // Active-season draft/rejected slugs stay protected (404) and never select an archived match
    const draftShadow = await unfollowProjectByRef("user_a", "secret-draft", store.db);
    assert.equal(draftShadow.ok, false);
    if (!draftShadow.ok) assert.equal(draftShadow.status, 404);
    const rejectedCheck = await unfollowProjectByRef("user_a", "rejected-app", store.db);
    assert.equal(rejectedCheck.ok, false);
    if (!rejectedCheck.ok) assert.equal(rejectedCheck.status, 404);
    assert.equal(
      store.follows.some((f) => f.userId === "user_a" && f.projectId === "proj_archived_shadowed"),
      true,
    );

    // Unfollowing active-season slug "alpha-kit" only targets active-season proj_alpha,
    // never unfollowing prior-season proj_archived_alpha
    await followProjectByRef("user_a", "alpha-kit", store.db);
    const activeUnfollow = await unfollowProjectByRef("user_a", "alpha-kit", store.db);
    assert.equal(activeUnfollow.ok, true);
    if (!activeUnfollow.ok) return;
    assert.equal(activeUnfollow.data.projectId, "proj_alpha");
    assert.equal(activeUnfollow.data.removed, true);
    assert.equal(
      store.follows.some((f) => f.userId === "user_a" && f.projectId === "proj_archived_alpha"),
      true,
    );

    // Previously approved but unpublished archived project can still be unfollowed idempotently by ID
    const oldUnpub1 = await unfollowProjectByRef("user_a", "proj_archived_unpub", store.db);
    assert.equal(oldUnpub1.ok, true);
    if (!oldUnpub1.ok) return;
    assert.equal(oldUnpub1.data.removed, true);
    assert.equal(oldUnpub1.data.projectId, "proj_archived_unpub");

    const oldUnpub2 = await unfollowProjectByRef("user_a", "proj_archived_unpub", store.db);
    assert.equal(oldUnpub2.ok, true);
    if (!oldUnpub2.ok) return;
    assert.equal(oldUnpub2.data.removed, false);
  });

  test("enforces user isolation, active-season filtering, pagination, and clean response shapes", async () => {
    const store = makeInMemoryServiceDb({
      ...makeSeed(),
      follows: [
        // Older season follow must be excluded from active-season GET
        {
          id: "pf_old",
          userId: "user_a",
          projectId: "proj_archived",
          createdAt: new Date("2025-11-20T00:00:00Z"),
        },
      ],
    });

    await followProjectByRef("user_a", "proj_alpha", store.db);
    await followProjectByRef("user_a", "proj_beta", store.db);
    await followProjectByRef("user_b", "proj_beta", store.db);

    const page1 = await listUserFollowedProjects("user_a", { page: 1, pageSize: 1 }, store.db);
    assert.deepEqual(page1.season, { slug: "2026", name: "Mergio 2026" });
    assert.equal(page1.total, 2);
    assert.equal(page1.pages, 2);
    assert.equal(page1.page, 1);
    assert.equal(page1.pageSize, 1);
    assert.equal(page1.projects.length, 1);
    // Most recently followed (proj_beta) appears first, with followerCount = 2
    assert.equal(page1.projects[0]?.project.id, "proj_beta");
    assert.equal(page1.projects[0]?.followerCount, 2);
    assert.equal(page1.projects[0]?.followed, true);
    assert.equal(typeof page1.projects[0]?.project.repos[0]?.githubRepoId, "string");
    assert.equal("issues" in (page1.projects[0]?.project ?? {}), false);

    const page2 = await listUserFollowedProjects("user_a", { page: 2, pageSize: 1 }, store.db);
    assert.equal(page2.projects.length, 1);
    assert.equal(page2.projects[0]?.project.id, "proj_alpha");
    assert.equal(page2.projects[0]?.followerCount, 1);
    // Unapproved repo is filtered out
    assert.deepEqual(
      page2.projects[0]?.project.repos.map((r) => r.fullName),
      ["org/alpha"],
    );

    // User B only sees User B's follow (proj_beta)
    const userBList = await listUserFollowedProjects("user_b", {}, store.db);
    assert.equal(userBList.total, 1);
    assert.equal(userBList.projects[0]?.project.id, "proj_beta");

    // Unfollowing by User A does not touch User B's follow
    await unfollowProjectByRef("user_a", "proj_beta", store.db);
    const userBAfter = await listUserFollowedProjects("user_b", {}, store.db);
    assert.equal(userBAfter.total, 1);
    assert.equal(userBAfter.projects[0]?.followerCount, 1);
  });

  test("handles absence of active season cleanly", async () => {
    const store = makeInMemoryServiceDb({
      ...makeSeed(),
      seasons: [
        {
          id: "season_old",
          slug: "2025",
          name: "Mergio 2025",
          isActive: false,
          createdAt: new Date("2025-11-01T00:00:00Z"),
        },
      ],
    });

    const listRes = await listUserFollowedProjects("user_a", {}, store.db);
    assert.deepEqual(listRes, {
      season: null,
      projects: [],
      page: 1,
      pageSize: 25,
      total: 0,
      pages: 1,
    });

    const followRes = await followProjectByRef("user_a", "proj_alpha", store.db);
    assert.equal(followRes.ok, false);
    if (!followRes.ok) assert.equal(followRes.status, 404);
  });

  test("validates followed-projects pagination query parameters", () => {
    assert.deepEqual(parseFollowedProjectsQuery(new URLSearchParams()), {
      ok: true,
      page: 1,
      pageSize: 25,
    });
    assert.deepEqual(parseFollowedProjectsQuery(new URLSearchParams("page=2&pageSize=10")), {
      ok: true,
      page: 2,
      pageSize: 10,
    });
    for (const invalid of ["page=0", "page=-1", "page=abc", "pageSize=0", "pageSize=51", "pageSize=1.5"]) {
      const parsed = parseFollowedProjectsQuery(new URLSearchParams(invalid));
      assert.equal(parsed.ok, false, `Expected failure for ${invalid}`);
    }
  });

  test("loads followed projects and open issues for dashboard without N+1 queries", async () => {
    const seed = makeSeed();
    const store = makeInMemoryServiceDb({
      ...seed,
      repos: [
        ...seed.repos,
        {
          id: "repo_alpha_suspended",
          projectId: "proj_alpha",
          githubRepoId: 103n,
          owner: "org",
          name: "alpha-suspended",
          approval: "APPROVED",
          trackingStatus: "SUSPENDED",
          removedAt: null,
          createdAt: new Date("2026-11-06T00:00:00Z"),
        },
        {
          id: "repo_alpha_removed",
          projectId: "proj_alpha",
          githubRepoId: 104n,
          owner: "org",
          name: "alpha-removed",
          approval: "APPROVED",
          trackingStatus: "ACTIVE",
          removedAt: new Date("2026-11-12T00:00:00Z"),
          createdAt: new Date("2026-11-06T00:00:00Z"),
        },
      ],
      follows: [
        // Non-contributor user_plain follows alpha, beta, plus non-live/archived projects
        {
          id: "pf_1",
          userId: "user_plain",
          projectId: "proj_alpha",
          createdAt: new Date("2026-11-20T00:00:00Z"),
        },
        {
          id: "pf_2",
          userId: "user_plain",
          projectId: "proj_beta",
          createdAt: new Date("2026-11-21T00:00:00Z"),
        },
        {
          id: "pf_other",
          userId: "user_other",
          projectId: "proj_beta",
          createdAt: new Date("2026-11-21T00:00:00Z"),
        },
        {
          id: "pf_draft_hidden",
          userId: "user_plain",
          projectId: "proj_draft",
          createdAt: new Date("2026-11-22T00:00:00Z"),
        },
        {
          id: "pf_archived_hidden",
          userId: "user_plain",
          projectId: "proj_archived",
          createdAt: new Date("2025-11-22T00:00:00Z"),
        },
      ],
      issues: [
        {
          id: "iss_unassigned_old",
          repoId: "repo_alpha_1",
          number: 10,
          title: "Unassigned older issue",
          url: "https://github.com/org/alpha/issues/10",
          state: "OPEN",
          labels: ["mergio", "beginner"],
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-11-24T10:00:00Z"),
        },
        {
          id: "iss_unassigned_new",
          repoId: "repo_beta_1",
          number: 20,
          title: "Unassigned newer issue",
          url: "https://github.com/org/beta/issues/20",
          state: "OPEN",
          labels: ["mergio", "advanced"],
          level: "ADVANCED",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-11-26T10:00:00Z"),
        },
        {
          id: "iss_assigned_included",
          repoId: "repo_alpha_1",
          number: 11,
          title: "Assigned open issue",
          url: "https://github.com/org/alpha/issues/11",
          state: "OPEN",
          labels: ["mergio", "intermediate"],
          level: "INTERMEDIATE",
          assigneeCount: 1,
          githubCreatedAt: new Date("2026-11-28T10:00:00Z"),
        },
        {
          id: "iss_closed_excluded",
          repoId: "repo_alpha_1",
          number: 12,
          title: "Closed issue",
          url: "https://github.com/org/alpha/issues/12",
          state: "CLOSED",
          labels: ["mergio"],
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-11-29T10:00:00Z"),
        },
        {
          id: "iss_pending_repo_excluded",
          repoId: "repo_alpha_pending",
          number: 13,
          title: "Pending repo issue",
          url: "https://github.com/org/alpha-pending/issues/13",
          state: "OPEN",
          labels: ["mergio"],
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-11-29T10:00:00Z"),
        },
        {
          id: "iss_suspended_repo_excluded",
          repoId: "repo_alpha_suspended",
          number: 14,
          title: "Suspended repo issue",
          url: "https://github.com/org/alpha-suspended/issues/14",
          state: "OPEN",
          labels: ["mergio"],
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-11-29T10:00:00Z"),
        },
        {
          id: "iss_removed_repo_excluded",
          repoId: "repo_alpha_removed",
          number: 15,
          title: "Removed repo issue",
          url: "https://github.com/org/alpha-removed/issues/15",
          state: "OPEN",
          labels: ["mergio"],
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-11-29T10:00:00Z"),
        },
        {
          id: "iss_draft_excluded",
          repoId: "repo_draft_1",
          number: 16,
          title: "Draft project issue",
          url: "https://github.com/org/draft/issues/16",
          state: "OPEN",
          labels: ["mergio"],
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-11-29T10:00:00Z"),
        },
        {
          id: "iss_archived_excluded",
          repoId: "repo_archived_1",
          number: 17,
          title: "Archived project issue",
          url: "https://github.com/org/legacy/issues/17",
          state: "OPEN",
          labels: ["mergio"],
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2025-11-29T10:00:00Z"),
        },
      ],
    });

    const season = {
      id: "season_active",
      slug: "2026",
      name: "Mergio 2026",
      scoringRules: null,
    };

    const dashboard = await loadFollowedProjectsDashboard(
      "user_plain",
      season,
      { issueLimit: 10 },
      store.db,
    );

    assert.equal(dashboard.hasActiveSeason, true);
    assert.deepEqual(
      dashboard.projects.map((item) => ({
        id: item.project.id,
        slug: item.project.slug,
        followers: item.followerCount,
      })),
      [
        { id: "proj_beta", slug: "beta-engine", followers: 2 },
        { id: "proj_alpha", slug: "alpha-kit", followers: 1 },
      ],
    );

    // Unassigned issues come first (newest first), followed by assigned open issues
    assert.deepEqual(
      dashboard.issues.map((issue) => ({
        id: issue.id,
        assigneeCount: issue.assigneeCount,
        levelName: issue.levelName,
      })),
      [
        { id: "iss_unassigned_new", assigneeCount: 0, levelName: "Advanced" },
        { id: "iss_unassigned_old", assigneeCount: 0, levelName: "Beginner" },
        { id: "iss_assigned_included", assigneeCount: 1, levelName: "Intermediate" },
      ],
    );

    // Batched queries only: 1 groupBy + 2 bounded findMany calls (unassigned + assigned)
    assert.deepEqual(store.getQueryCounts(), {
      followGroupByCalls: 1,
      issueFindManyCalls: 2,
    });

    // Limit caps results while still prioritizing unassigned first
    const limited = await loadFollowedProjectsDashboard(
      "user_plain",
      season,
      { issueLimit: 2 },
      store.db,
    );
    assert.deepEqual(
      limited.issues.map((i) => i.id),
      ["iss_unassigned_new", "iss_unassigned_old"],
    );

    // No active season and no followed projects return clean empty states
    const noSeason = await loadFollowedProjectsDashboard("user_plain", null, {}, store.db);
    assert.deepEqual(noSeason, { hasActiveSeason: false, projects: [], issues: [] });

    const noFollows = await loadFollowedProjectsDashboard("user_none", season, {}, store.db);
    assert.deepEqual(noFollows, { hasActiveSeason: true, projects: [], issues: [] });
  });

  test("validates safe external issue URLs and renders IssueRow cleanly", () => {
    assert.equal(
      safeExternalIssueUrl("https://github.com/org/repo/issues/5"),
      "https://github.com/org/repo/issues/5",
    );
    assert.equal(safeExternalIssueUrl("javascript:alert(1)"), null);
    assert.equal(safeExternalIssueUrl("not-a-url"), null);

    const html = renderToStaticMarkup(
      createElement(IssueRow, {
        issue: {
          id: "iss_1",
          number: 42,
          title: "Fix sidebar overflow",
          url: "https://github.com/org/alpha/issues/42",
          level: "INTERMEDIATE",
          levelName: "Intermediate",
          points: 20,
          assigneeCount: 1,
          repo: "org/alpha",
          project: { slug: "alpha-kit", name: "Alpha Kit" },
          openedAt: new Date("2026-11-26T10:00:00Z"),
        },
      }),
    );

    assert.match(html, /href="https:\/\/github\.com\/org\/alpha\/issues\/42"/);
    assert.match(html, /Fix sidebar overflow/);
    assert.match(html, /href="\/projects\/alpha-kit"/);
    assert.match(html, /Alpha Kit/);
    assert.match(html, /Assigned/);
    assert.match(html, /Intermediate · 20 pts/);
  });
});
