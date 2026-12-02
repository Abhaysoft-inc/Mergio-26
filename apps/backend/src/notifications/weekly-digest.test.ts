import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { EmailOutbox, IssueState, Prisma, PrLevel, ProjectStatus, RepoApproval, RepoTrackingStatus } from "@repo/db";
import {
  isWeeklyDigestDue,
  previousIstWeekWindow,
  processWeeklyDigest,
  renderWeeklyDigestEmail,
  runWeeklyDigestTick,
  sanitizeExternalUrl,
  weeklyDigestDedupeKey,
  weeklyDigestVerificationId,
  type OverallRankMap,
  type WeeklyDigestClaimTx,
  type WeeklyDigestDb,
  type WeeklyDigestIssueRow,
  type WeeklyDigestSeason,
} from "./weekly-digest";

type MemoryUser = {
  id: string;
  email: string;
  name: string;
  bannedAt: Date | null;
  contributorApproved: boolean;
};

type MemoryProject = {
  id: string;
  seasonId: string;
  slug: string;
  name: string;
  status: ProjectStatus;
};

type MemoryRepo = {
  id: string;
  projectId: string;
  owner: string;
  name: string;
  approval: RepoApproval;
  trackingStatus: RepoTrackingStatus;
  removedAt: Date | null;
};

type MemoryIssue = {
  id: string;
  repoId: string;
  number: number;
  title: string;
  url: string;
  state: IssueState;
  level: PrLevel | null;
  assigneeCount: number;
  githubCreatedAt: Date;
  lastSyncedAt: Date;
};

type MemoryScoreEvent = {
  seasonId: string;
  userId: string;
  points: number;
  effectiveAt: Date;
};

type MemoryVerification = {
  id: string;
  identifier: string;
  value: string;
  expiresAt: Date;
};

function makeWeeklyDigestMockDb(seed: {
  season: WeeklyDigestSeason | null;
  users: MemoryUser[];
  preferences?: Array<{ userId: string; category: string; emailEnabled: boolean }>;
  scoreEvents?: MemoryScoreEvent[];
  snapshotEntries?: Array<{ snapshotId: string; board: string; entityId: string; rank: number; points: number }>;
  projects?: MemoryProject[];
  repos?: MemoryRepo[];
  follows?: Array<{ userId: string; projectId: string; createdAt: Date }>;
  issues?: MemoryIssue[];
  emails?: EmailOutbox[];
  verifications?: MemoryVerification[];
  onCreateManyEmails?: (batchIndex: number) => void;
}) {
  let season = seed.season ? { ...seed.season } : null;
  const users = seed.users.map((u) => ({ ...u }));
  const preferences = (seed.preferences ?? []).map((p) => ({ ...p }));
  const scoreEvents = (seed.scoreEvents ?? []).map((e) => ({ ...e }));
  const snapshotEntries = (seed.snapshotEntries ?? []).map((s) => ({ ...s }));
  const projects = (seed.projects ?? []).map((p) => ({ ...p }));
  const repos = (seed.repos ?? []).map((r) => ({ ...r }));
  const follows = (seed.follows ?? []).map((f) => ({ ...f }));
  const issues = (seed.issues ?? []).map((i) => ({ ...i }));
  const emails: EmailOutbox[] = (seed.emails ?? []).map((e) => ({ ...e }));
  const verifications: MemoryVerification[] = (seed.verifications ?? []).map((v) => ({ ...v }));

  let seq = 0;
  let createManyBatchCount = 0;
  let txQueue = Promise.resolve();
  const queryCounts = {
    userFindMany: 0,
    prefFindMany: 0,
    scoreEventGroupBy: 0,
    followFindMany: 0,
    issueFindMany: 0,
  };

  function isLiveProject(project: MemoryProject, seasonId?: string): boolean {
    if (seasonId && project.seasonId !== seasonId) return false;
    if (project.status !== "APPROVED") return false;
    return repos.some(
      (r) => r.projectId === project.id && r.approval === "APPROVED" && r.removedAt === null,
    );
  }

  const claimTx: WeeklyDigestClaimTx = {
    async $executeRaw() {
      // Serialized by txQueue in $transaction()
      return 0;
    },
    verification: {
      async findFirst(args) {
        const found = verifications.find((v) => v.identifier === args.where.identifier);
        return found ? { id: found.id, value: found.value, expiresAt: found.expiresAt } : null;
      },
      async create(args) {
        if (verifications.some((v) => v.identifier === args.data.identifier)) {
          throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
        }
        const row: MemoryVerification = { ...args.data };
        verifications.push(row);
        return { id: row.id };
      },
      async updateMany(args) {
        let count = 0;
        for (const v of verifications) {
          if (args.where.id !== undefined && v.id !== args.where.id) continue;
          if (args.where.value !== undefined && v.value !== args.where.value) continue;
          if (
            args.where.expiresAt instanceof Date &&
            v.expiresAt.getTime() !== args.where.expiresAt.getTime()
          ) {
            continue;
          }
          if (args.data.value !== undefined) v.value = args.data.value;
          if (args.data.expiresAt !== undefined) v.expiresAt = args.data.expiresAt;
          count += 1;
        }
        return { count };
      },
    },
  };

  const db = {
    ...claimTx,
    async $transaction<T>(fn: (tx: WeeklyDigestClaimTx) => Promise<T>): Promise<T> {
      const next = txQueue.then(() => fn(claimTx));
      txQueue = next.then(
        () => undefined,
        () => undefined,
      );
      return next;
    },
    season: {
      async findFirst() {
        return season ? { ...season } : null;
      },
    },
    user: {
      async findMany(args: { where: Prisma.UserWhereInput }) {
        queryCounts.userFindMany += 1;
        return users
          .filter((u) => {
            if ("bannedAt" in args.where && args.where.bannedAt === null && u.bannedAt !== null) {
              return false;
            }
            const hasFollow = follows.some((f) => {
              if (f.userId !== u.id) return false;
              const p = projects.find((proj) => proj.id === f.projectId);
              return p ? isLiveProject(p, season?.id) : false;
            });
            const hasScore = scoreEvents.some(
              (s) => s.userId === u.id && (!season || s.seasonId === season.id),
            );
            return u.contributorApproved || hasFollow || hasScore;
          })
          .map((u) => ({ id: u.id, email: u.email, name: u.name, bannedAt: u.bannedAt }));
      },
    },
    notificationPreference: {
      async findMany(args: { where: { category: string; userId: { in: string[] } } }) {
        queryCounts.prefFindMany += 1;
        return preferences
          .filter(
            (p) =>
              p.category === args.where.category && args.where.userId.in.includes(p.userId),
          )
          .map((p) => ({ userId: p.userId, emailEnabled: p.emailEnabled }));
      },
    },
    scoreEvent: {
      async groupBy(args: {
        where: {
          seasonId?: string;
          userId?: { in: string[] };
          effectiveAt?: { lte?: Date; gte?: Date; lt?: Date };
        };
      }) {
        queryCounts.scoreEventGroupBy += 1;
        const sums = new Map<string, number>();
        for (const ev of scoreEvents) {
          if (args.where.seasonId && ev.seasonId !== args.where.seasonId) continue;
          if (args.where.userId?.in && !args.where.userId.in.includes(ev.userId)) continue;
          const eff = args.where.effectiveAt;
          if (eff?.lte && ev.effectiveAt > eff.lte) continue;
          if (eff?.gte && ev.effectiveAt < eff.gte) continue;
          if (eff?.lt && ev.effectiveAt >= eff.lt) continue;
          sums.set(ev.userId, (sums.get(ev.userId) ?? 0) + ev.points);
        }
        return [...sums.entries()].map(([userId, points]) => ({
          userId,
          _sum: { points },
        }));
      },
    },
    leaderboardSnapshotEntry: {
      async findMany(args: { where: { snapshotId: string; board: string } }) {
        return snapshotEntries
          .filter(
            (e) => e.snapshotId === args.where.snapshotId && e.board === args.where.board,
          )
          .map((e) => ({ entityId: e.entityId, rank: e.rank, points: e.points }));
      },
    },
    projectFollow: {
      async findMany(args: { where: { userId: { in: string[] } } }) {
        queryCounts.followFindMany += 1;
        return follows
          .filter((f) => {
            if (!args.where.userId.in.includes(f.userId)) return false;
            const p = projects.find((proj) => proj.id === f.projectId);
            return p ? isLiveProject(p, season?.id) : false;
          })
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
          .map((f) => ({ userId: f.userId, projectId: f.projectId }));
      },
    },
    programIssue: {
      async findMany(args: {
        where: {
          state?: IssueState;
          githubCreatedAt?: { gte?: Date; lt?: Date };
          repo?: { project?: { id?: { in: string[] } } };
        };
      }) {
        queryCounts.issueFindMany += 1;
        const allowedProjectIds = args.where.repo?.project?.id?.in;
        return issues
          .filter((issue) => {
            if (args.where.state && issue.state !== args.where.state) return false;
            const range = args.where.githubCreatedAt;
            if (range?.gte && issue.githubCreatedAt < range.gte) return false;
            if (range?.lt && issue.githubCreatedAt >= range.lt) return false;
            const repo = repos.find((r) => r.id === issue.repoId);
            if (!repo || repo.approval !== "APPROVED" || repo.removedAt !== null || repo.trackingStatus !== "ACTIVE") {
              return false;
            }
            const project = projects.find((p) => p.id === repo.projectId);
            if (!project || !isLiveProject(project, season?.id)) return false;
            if (allowedProjectIds && !allowedProjectIds.includes(project.id)) return false;
            return true;
          })
          .sort(
            (a, b) =>
              Number(a.assigneeCount > 0) - Number(b.assigneeCount > 0) ||
              b.githubCreatedAt.getTime() - a.githubCreatedAt.getTime() ||
              a.id.localeCompare(b.id),
          )
          .map((issue): WeeklyDigestIssueRow => {
            const repo = repos.find((r) => r.id === issue.repoId)!;
            const project = projects.find((p) => p.id === repo.projectId)!;
            return {
              id: issue.id,
              number: issue.number,
              title: issue.title,
              url: issue.url,
              level: issue.level,
              assigneeCount: issue.assigneeCount,
              githubCreatedAt: issue.githubCreatedAt,
              repo: {
                owner: repo.owner,
                name: repo.name,
                projectId: project.id,
                project: { id: project.id, slug: project.slug, name: project.name },
              },
            };
          });
      },
    },
    emailOutbox: {
      async createMany(args: { data: Prisma.EmailOutboxCreateManyInput[]; skipDuplicates?: boolean }) {
        createManyBatchCount += 1;
        seed.onCreateManyEmails?.(createManyBatchCount);
        let count = 0;
        for (const item of args.data) {
          if (
            args.skipDuplicates &&
            item.toUserId &&
            item.dedupeKey &&
            emails.some((e) => e.toUserId === item.toUserId && e.dedupeKey === item.dedupeKey)
          ) {
            continue;
          }
          const now = new Date();
          emails.push({
            id: `outbox_${++seq}`,
            toEmail: item.toEmail,
            toUserId: item.toUserId ?? null,
            category: item.category,
            templateKey: item.templateKey ?? null,
            kind: item.kind ?? "BULK",
            unsubscribeUrl: item.unsubscribeUrl ?? null,
            announcementId: item.announcementId ?? null,
            invitationId: item.invitationId ?? null,
            subject: item.subject,
            text: item.text,
            html: item.html,
            dedupeKey: item.dedupeKey ?? null,
            status: "PENDING",
            attempts: 0,
            lastError: null,
            lockedAt: null,
            nextAttemptAt: now,
            sentAt: null,
            createdAt: now,
            updatedAt: now,
          });
          count += 1;
        }
        return { count };
      },
    },
  };

  return {
    db: db as unknown as WeeklyDigestDb,
    emails,
    verifications,
    queryCounts,
    setSeason(next: WeeklyDigestSeason | null) {
      season = next ? { ...next } : null;
    },
  };
}

function makeSeason(overrides: Partial<WeeklyDigestSeason> = {}): WeeklyDigestSeason {
  return {
    id: "season_2026",
    slug: "2026",
    name: "Mergio 2026",
    scoringRules: null,
    codingStartsAt: new Date("2026-11-15T00:00:00.000Z"),
    codingEndsAt: new Date("2026-12-31T00:00:00.000Z"),
    leaderboardFrozenAt: null,
    leaderboardAutoFreeze: true,
    freezeSnapshotId: null,
    finalizedAt: null,
    finalSnapshotId: null,
    ...overrides,
  };
}

describe("weekly digest scheduling and IST date boundaries", () => {
  test("remains due from Monday 08:00 IST through Sunday 23:59 IST and rolls over on next Monday 00:00 IST", () => {
    // Monday 2026-12-07 00:00 IST = Sun 2026-12-06 18:30 UTC (not yet due)
    assert.equal(isWeeklyDigestDue(new Date("2026-12-06T18:30:00.000Z")), false);
    // Monday 2026-12-07 07:59 IST = 02:29 UTC (not yet due)
    assert.equal(isWeeklyDigestDue(new Date("2026-12-07T02:29:00.000Z")), false);

    // Monday 2026-12-07 08:00 IST = 02:30 UTC (becomes due)
    const monday0800Ist = new Date("2026-12-07T02:30:00.000Z");
    assert.equal(isWeeklyDigestDue(monday0800Ist), true);

    // Tuesday through Sunday remain due for the same completed week (2026-11-30)
    const tuesdayToSunday = [
      "2026-12-08T03:30:00.000Z", // Tue 09:00 IST
      "2026-12-09T09:00:00.000Z", // Wed 14:30 IST
      "2026-12-10T18:29:00.000Z", // Thu 23:59 IST
      "2026-12-11T04:00:00.000Z", // Fri 09:30 IST
      "2026-12-12T12:00:00.000Z", // Sat 17:30 IST
      "2026-12-13T18:29:59.000Z", // Sun 23:59:59 IST
    ];
    for (const iso of tuesdayToSunday) {
      const instant = new Date(iso);
      assert.equal(isWeeklyDigestDue(instant), true, `Expected ${iso} to remain due`);
      const w = previousIstWeekWindow(instant);
      assert.equal(w.weekKey, "2026-11-30");
      assert.equal(w.startDay, "2026-11-30");
      assert.equal(w.endDay, "2026-12-06");
    }

    const window = previousIstWeekWindow(monday0800Ist);
    // Mon 2026-11-30 00:00 IST = Sun 2026-11-29 18:30 UTC
    assert.equal(window.weekStart.toISOString(), "2026-11-29T18:30:00.000Z");
    // Mon 2026-12-07 00:00 IST = Sun 2026-12-06 18:30 UTC
    assert.equal(window.weekEnd.toISOString(), "2026-12-06T18:30:00.000Z");

    // Week rollover: Monday 2026-12-14 00:00 IST = Sun 2026-12-13 18:30 UTC
    const nextMondayMidnightIst = new Date("2026-12-13T18:30:00.000Z");
    assert.equal(isWeeklyDigestDue(nextMondayMidnightIst), false);
    // Monday 2026-12-14 08:00 IST = 02:30 UTC (new week due)
    const nextMonday0800Ist = new Date("2026-12-14T02:30:00.000Z");
    assert.equal(isWeeklyDigestDue(nextMonday0800Ist), true);
    const nextWindow = previousIstWeekWindow(nextMonday0800Ist);
    assert.equal(nextWindow.weekKey, "2026-12-07");
    assert.equal(nextWindow.startDay, "2026-12-07");
    assert.equal(nextWindow.endDay, "2026-12-13");
  });

  test("does not run before Monday 08:00 IST", async () => {
    const store = makeWeeklyDigestMockDb({
      season: makeSeason(),
      users: [
        {
          id: "u_1",
          email: "u1@example.com",
          name: "Asha",
          bannedAt: null,
          contributorApproved: true,
        },
      ],
    });
    const res = await processWeeklyDigest(new Date("2026-12-07T02:29:00.000Z"), { db: store.db });
    assert.equal(res.status, "not_due");
    assert.equal(store.emails.length, 0);
    assert.equal(store.verifications.length, 0);
  });

  test("recovers on Tuesday after a full Monday outage, ignores already-completed week, and sends new week after rollover", async () => {
    const store = makeWeeklyDigestMockDb({
      season: makeSeason(),
      users: [
        {
          id: "u_1",
          email: "u1@example.com",
          name: "Asha",
          bannedAt: null,
          contributorApproved: true,
        },
      ],
      scoreEvents: [
        {
          seasonId: "season_2026",
          userId: "u_1",
          points: 25,
          effectiveAt: new Date("2026-12-02T10:00:00.000Z"), // in week 2026-11-30
        },
        {
          seasonId: "season_2026",
          userId: "u_1",
          points: 35,
          effectiveAt: new Date("2026-12-09T10:00:00.000Z"), // in week 2026-12-07
        },
      ],
    });

    // Workers were down all Monday; first tick runs Tuesday 2026-12-08 09:00 IST (03:30 UTC)
    let cachedWeek: string | null = null;
    const tuesdayTick = await runWeeklyDigestTick(new Date("2026-12-08T03:30:00.000Z"), cachedWeek, {
      db: store.db,
      loadLiveOverallRanks: async () => ({ byUserId: new Map([["u_1", { rank: 1, points: 25 }]]), rankedContributors: 1 }),
    });
    cachedWeek = tuesdayTick.cachedWeekKey;
    assert.equal(tuesdayTick.summary?.status, "completed");
    assert.equal(tuesdayTick.summary?.weekKey, "2026-11-30");
    assert.equal(tuesdayTick.summary?.queued, 1);
    assert.equal(cachedWeek, "2026-11-30");

    // Repeated tick on Wednesday (same worker) skips cleanly via cachedWeekKey
    const wedTick = await runWeeklyDigestTick(new Date("2026-12-09T03:30:00.000Z"), cachedWeek, {
      db: store.db,
    });
    assert.equal(wedTick.summary, null);

    // Fresh restarted worker on Sunday (cachedWeek = null) hits Verification "completed" marker
    const sundayRestart = await processWeeklyDigest(new Date("2026-12-13T15:00:00.000Z"), {
      db: store.db,
    });
    assert.equal(sundayRestart.status, "already_completed");
    assert.equal(sundayRestart.queued, 0);
    assert.equal(store.emails.length, 1);

    // Week rolls over: Monday 2026-12-14 07:59 IST is not due yet
    const preRollover = await runWeeklyDigestTick(new Date("2026-12-14T02:29:00.000Z"), cachedWeek, {
      db: store.db,
    });
    assert.equal(preRollover.summary, null);
    assert.equal(preRollover.cachedWeekKey, "2026-11-30");

    // Monday 2026-12-14 08:00 IST processes the new reporting week (2026-12-07)
    const nextWeekTick = await runWeeklyDigestTick(new Date("2026-12-14T02:30:00.000Z"), cachedWeek, {
      db: store.db,
      loadLiveOverallRanks: async () => ({ byUserId: new Map([["u_1", { rank: 1, points: 60 }]]), rankedContributors: 1 }),
    });
    assert.equal(nextWeekTick.summary?.status, "completed");
    assert.equal(nextWeekTick.summary?.weekKey, "2026-12-07");
    assert.equal(nextWeekTick.summary?.queued, 1);
    assert.equal(nextWeekTick.cachedWeekKey, "2026-12-07");
    assert.equal(store.emails.length, 2);
  });

  test("runWeeklyDigestTick does not cache weekKey while digest is still in_progress", async () => {
    const tuesday = new Date("2026-12-08T03:30:00.000Z");
    const store = makeWeeklyDigestMockDb({
      season: makeSeason(),
      users: [
        {
          id: "u_1",
          email: "u1@example.com",
          name: "Asha",
          bannedAt: null,
          contributorApproved: true,
        },
      ],
      scoreEvents: [
        {
          seasonId: "season_2026",
          userId: "u_1",
          points: 20,
          effectiveAt: new Date("2026-12-02T10:00:00.000Z"),
        },
      ],
      verifications: [
        {
          id: "ver_in_prog",
          identifier: weeklyDigestVerificationId("2026-11-30"),
          value: "in-progress:other-worker",
          expiresAt: new Date(tuesday.getTime() + 60_000),
        },
      ],
    });

    const first = await runWeeklyDigestTick(tuesday, null, { db: store.db });
    assert.equal(first.summary?.status, "in_progress");
    assert.equal(first.cachedWeekKey, null);

    // Once the lease expires without completion, the next tick retries and succeeds
    const afterExpiry = new Date(tuesday.getTime() + 120_000);
    const second = await runWeeklyDigestTick(afterExpiry, first.cachedWeekKey, {
      db: store.db,
      loadLiveOverallRanks: async () => ({ byUserId: new Map(), rankedContributors: 0 }),
    });
    assert.equal(second.summary?.status, "completed");
    assert.equal(second.summary?.recovered, true);
    assert.equal(second.summary?.queued, 1);
    assert.equal(second.cachedWeekKey, "2026-11-30");
  });

  test("does not mark week completed when no active season exists and recovers once activated later in week", async () => {
    const store = makeWeeklyDigestMockDb({
      season: null,
      users: [
        {
          id: "u_1",
          email: "u1@example.com",
          name: "Asha",
          bannedAt: null,
          contributorApproved: true,
        },
      ],
      scoreEvents: [
        {
          seasonId: "season_2026",
          userId: "u_1",
          points: 25,
          effectiveAt: new Date("2026-12-02T10:00:00.000Z"),
        },
      ],
    });

    // Monday 08:00 IST: no active season yet
    let cachedWeek: string | null = null;
    const mondayTick = await runWeeklyDigestTick(new Date("2026-12-07T02:30:00.000Z"), cachedWeek, {
      db: store.db,
    });
    cachedWeek = mondayTick.cachedWeekKey;
    assert.equal(mondayTick.summary?.status, "skipped_no_active_season");
    assert.equal(cachedWeek, null);
    assert.equal(store.emails.length, 0);

    const markerAfterSkip = store.verifications.find(
      (v) => v.identifier === weeklyDigestVerificationId("2026-11-30"),
    );
    assert.notEqual(markerAfterSkip?.value, "completed");

    // Repeated tick on Tuesday while still no active season keeps retrying without marking completed
    const tuesdaySkip = await runWeeklyDigestTick(new Date("2026-12-08T03:00:00.000Z"), cachedWeek, {
      db: store.db,
    });
    cachedWeek = tuesdaySkip.cachedWeekKey;
    assert.equal(tuesdaySkip.summary?.status, "skipped_no_active_season");
    assert.equal(cachedWeek, null);

    // Season is activated Wednesday afternoon; next tick sends the digest for 2026-11-30
    store.setSeason(makeSeason());
    const wednesdayTick = await runWeeklyDigestTick(new Date("2026-12-09T09:00:00.000Z"), cachedWeek, {
      db: store.db,
      loadLiveOverallRanks: async () => ({ byUserId: new Map([["u_1", { rank: 1, points: 25 }]]), rankedContributors: 1 }),
    });
    cachedWeek = wednesdayTick.cachedWeekKey;
    assert.equal(wednesdayTick.summary?.status, "completed");
    assert.equal(wednesdayTick.summary?.weekKey, "2026-11-30");
    assert.equal(wednesdayTick.summary?.queued, 1);
    assert.equal(cachedWeek, "2026-11-30");
    assert.equal(store.emails.length, 1);

    // Completed week is now suppressed both in worker cache and via Verification marker
    const thursdayTick = await runWeeklyDigestTick(new Date("2026-12-10T09:00:00.000Z"), cachedWeek, {
      db: store.db,
    });
    assert.equal(thursdayTick.summary, null);

    const restartCheck = await processWeeklyDigest(new Date("2026-12-10T09:05:00.000Z"), {
      db: store.db,
    });
    assert.equal(restartCheck.status, "already_completed");
    assert.equal(store.emails.length, 1);
  });

  test("does not mark week completed before codingStartsAt and retries if codingStartsAt moves earlier", async () => {
    const store = makeWeeklyDigestMockDb({
      season: makeSeason({
        codingStartsAt: new Date("2026-12-10T00:00:00.000Z"),
      }),
      users: [
        {
          id: "u_1",
          email: "u1@example.com",
          name: "Asha",
          bannedAt: null,
          contributorApproved: true,
        },
      ],
      scoreEvents: [
        {
          seasonId: "season_2026",
          userId: "u_1",
          points: 25,
          effectiveAt: new Date("2026-12-02T10:00:00.000Z"),
        },
      ],
    });

    // Monday 08:00 IST: reporting week 2026-11-30 ends before codingStartsAt -> temporary skip
    let cachedWeek: string | null = null;
    const mondayTick = await runWeeklyDigestTick(new Date("2026-12-07T02:30:00.000Z"), cachedWeek, {
      db: store.db,
    });
    cachedWeek = mondayTick.cachedWeekKey;
    assert.equal(mondayTick.summary?.status, "skipped_before_coding_start");
    assert.equal(cachedWeek, null);
    assert.notEqual(
      store.verifications.find((v) => v.identifier === weeklyDigestVerificationId("2026-11-30"))?.value,
      "completed",
    );

    // Coding start is moved back to cover the week; Tuesday tick picks it up and completes it once
    store.setSeason(makeSeason({ codingStartsAt: new Date("2026-11-01T00:00:00.000Z") }));
    const tuesdayTick = await runWeeklyDigestTick(new Date("2026-12-08T03:30:00.000Z"), cachedWeek, {
      db: store.db,
      loadLiveOverallRanks: async () => ({ byUserId: new Map([["u_1", { rank: 1, points: 25 }]]), rankedContributors: 1 }),
    });
    assert.equal(tuesdayTick.summary?.status, "completed");
    assert.equal(tuesdayTick.summary?.queued, 1);
    assert.equal(tuesdayTick.cachedWeekKey, "2026-11-30");
    assert.equal(store.emails.length, 1);

    // Repeating processWeeklyDigest skips due to completed marker
    const duplicateCheck = await processWeeklyDigest(new Date("2026-12-08T04:00:00.000Z"), {
      db: store.db,
    });
    assert.equal(duplicateCheck.status, "already_completed");
    assert.equal(store.emails.length, 1);
  });

  test("marks week completed cleanly after codingEndsAt window expires", async () => {
    const store = makeWeeklyDigestMockDb({
      season: makeSeason({
        codingEndsAt: new Date("2026-11-15T00:00:00.000Z"),
      }),
      users: [
        {
          id: "u_1",
          email: "u1@example.com",
          name: "Asha",
          bannedAt: null,
          contributorApproved: true,
        },
      ],
    });

    const first = await runWeeklyDigestTick(new Date("2026-12-07T02:30:00.000Z"), null, {
      db: store.db,
    });
    assert.equal(first.summary?.status, "skipped_outside_season");
    assert.equal(first.cachedWeekKey, "2026-11-30");

    const second = await processWeeklyDigest(new Date("2026-12-08T02:30:00.000Z"), {
      db: store.db,
    });
    assert.equal(second.status, "already_completed");
  });
});

describe("weekly digest content, filtering, security, and batching", () => {
  test("computes rank/points, filters issues by githubCreatedAt and eligibility, skips muted/banned/empty users", async () => {
    const runAt = new Date("2026-12-07T02:30:00.000Z"); // Monday 08:00 IST

    const store = makeWeeklyDigestMockDb({
      season: makeSeason(),
      users: [
        {
          id: "u_active",
          email: "active@example.com",
          name: "Asha <Script>",
          bannedAt: null,
          contributorApproved: true,
        },
        {
          id: "u_muted",
          email: "muted@example.com",
          name: "Muted User",
          bannedAt: null,
          contributorApproved: true,
        },
        {
          id: "u_banned",
          email: "banned@example.com",
          name: "Banned User",
          bannedAt: new Date("2026-12-01T00:00:00.000Z"),
          contributorApproved: true,
        },
        {
          id: "u_empty",
          email: "empty@example.com",
          name: "Empty User",
          bannedAt: null,
          contributorApproved: true,
        },
        {
          id: "u_follower_only",
          email: "follower@example.com",
          name: "Project Watcher",
          bannedAt: null,
          contributorApproved: false,
        },
      ],
      preferences: [{ userId: "u_muted", category: "weekly-digest", emailEnabled: false }],
      scoreEvents: [
        // Prior week points (included in total, excluded from weekly)
        {
          seasonId: "season_2026",
          userId: "u_active",
          points: 40,
          effectiveAt: new Date("2026-11-28T10:00:00.000Z"),
        },
        // Previous IST week points (included in both total and weekly)
        {
          seasonId: "season_2026",
          userId: "u_active",
          points: 25,
          effectiveAt: new Date("2026-12-02T10:00:00.000Z"),
        },
        // Points on Monday 00:00 IST (belongs to new week, excluded from weeklyPoints)
        {
          seasonId: "season_2026",
          userId: "u_active",
          points: 10,
          effectiveAt: new Date("2026-12-06T18:30:00.000Z"),
        },
        {
          seasonId: "season_2026",
          userId: "u_muted",
          points: 50,
          effectiveAt: new Date("2026-12-03T10:00:00.000Z"),
        },
      ],
      projects: [
        {
          id: "proj_live",
          seasonId: "season_2026",
          slug: "mergio-live",
          name: "Mergio <Live>",
          status: "APPROVED",
        },
        {
          id: "proj_draft",
          seasonId: "season_2026",
          slug: "mergio-draft",
          name: "Draft Project",
          status: "DRAFT",
        },
      ],
      repos: [
        {
          id: "repo_active",
          projectId: "proj_live",
          owner: "org",
          name: "core",
          approval: "APPROVED",
          trackingStatus: "ACTIVE",
          removedAt: null,
        },
        {
          id: "repo_suspended",
          projectId: "proj_live",
          owner: "org",
          name: "paused",
          approval: "APPROVED",
          trackingStatus: "SUSPENDED",
          removedAt: null,
        },
        {
          id: "repo_removed",
          projectId: "proj_live",
          owner: "org",
          name: "removed",
          approval: "APPROVED",
          trackingStatus: "ACTIVE",
          removedAt: new Date("2026-12-01T00:00:00.000Z"),
        },
        {
          id: "repo_pending",
          projectId: "proj_live",
          owner: "org",
          name: "pending",
          approval: "PENDING",
          trackingStatus: "ACTIVE",
          removedAt: null,
        },
        {
          id: "repo_draft",
          projectId: "proj_draft",
          owner: "org",
          name: "draft",
          approval: "APPROVED",
          trackingStatus: "ACTIVE",
          removedAt: null,
        },
      ],
      follows: [
        { userId: "u_active", projectId: "proj_live", createdAt: new Date("2026-11-25T00:00:00Z") },
        { userId: "u_active", projectId: "proj_draft", createdAt: new Date("2026-11-25T00:00:00Z") },
        { userId: "u_follower_only", projectId: "proj_live", createdAt: new Date("2026-11-26T00:00:00Z") },
      ],
      issues: [
        // Included: OPEN, created during Nov 30 - Dec 6 IST on active approved repo
        {
          id: "iss_new_ok",
          repoId: "repo_active",
          number: 7,
          title: "Fix <XSS> & layout",
          url: "https://github.com/org/core/issues/7",
          state: "OPEN",
          level: "INTERMEDIATE",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-12-03T12:00:00.000Z"),
          lastSyncedAt: new Date("2026-12-03T12:05:00.000Z"),
        },
        // Excluded: old githubCreatedAt even though lastSyncedAt is inside the week!
        {
          id: "iss_old_resynced",
          repoId: "repo_active",
          number: 2,
          title: "Old issue re-synced this week",
          url: "https://github.com/org/core/issues/2",
          state: "OPEN",
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-11-29T18:29:59.000Z"), // 23:59:59 IST Sunday prior week
          lastSyncedAt: new Date("2026-12-05T10:00:00.000Z"),
        },
        // Excluded: created after weekEnd (Monday 00:00 IST)
        {
          id: "iss_next_week",
          repoId: "repo_active",
          number: 8,
          title: "Next week issue",
          url: "https://github.com/org/core/issues/8",
          state: "OPEN",
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-12-06T18:30:00.000Z"),
          lastSyncedAt: new Date("2026-12-06T18:35:00.000Z"),
        },
        // Excluded: CLOSED
        {
          id: "iss_closed",
          repoId: "repo_active",
          number: 9,
          title: "Closed issue",
          url: "https://github.com/org/core/issues/9",
          state: "CLOSED",
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-12-04T12:00:00.000Z"),
          lastSyncedAt: new Date("2026-12-04T12:05:00.000Z"),
        },
        // Excluded: suspended / removed / pending / draft repos
        {
          id: "iss_suspended",
          repoId: "repo_suspended",
          number: 10,
          title: "Suspended repo issue",
          url: "https://github.com/org/paused/issues/10",
          state: "OPEN",
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-12-04T12:00:00.000Z"),
          lastSyncedAt: new Date("2026-12-04T12:05:00.000Z"),
        },
        {
          id: "iss_removed",
          repoId: "repo_removed",
          number: 11,
          title: "Removed repo issue",
          url: "https://github.com/org/removed/issues/11",
          state: "OPEN",
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-12-04T12:00:00.000Z"),
          lastSyncedAt: new Date("2026-12-04T12:05:00.000Z"),
        },
        {
          id: "iss_pending",
          repoId: "repo_pending",
          number: 12,
          title: "Pending repo issue",
          url: "https://github.com/org/pending/issues/12",
          state: "OPEN",
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-12-04T12:00:00.000Z"),
          lastSyncedAt: new Date("2026-12-04T12:05:00.000Z"),
        },
        {
          id: "iss_draft",
          repoId: "repo_draft",
          number: 13,
          title: "Draft project issue",
          url: "https://github.com/org/draft/issues/13",
          state: "OPEN",
          level: "BEGINNER",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-12-04T12:00:00.000Z"),
          lastSyncedAt: new Date("2026-12-04T12:05:00.000Z"),
        },
      ],
    });

    const mockRanks: OverallRankMap = {
      rankedContributors: 12,
      byUserId: new Map([["u_active", { rank: 3, points: 75 }]]),
    };

    const summary = await processWeeklyDigest(runAt, {
      db: store.db,
      loadLiveOverallRanks: async () => mockRanks,
      baseUrl: "https://mergio.example",
      unsubscribeSecret: "test-secret-for-unsubscribe",
    });

    assert.equal(summary.status, "completed");
    assert.equal(summary.weekKey, "2026-11-30");
    assert.equal(summary.candidates, 4); // banned user excluded
    assert.equal(summary.muted, 1);
    assert.equal(summary.skippedEmpty, 1); // u_empty suppressed
    assert.equal(summary.queued, 2); // u_active + u_follower_only

    assert.equal(store.emails.length, 2);
    const activeEmail = store.emails.find((e) => e.toUserId === "u_active")!;
    assert.equal(activeEmail.category, "weekly-digest");
    assert.equal(activeEmail.dedupeKey, weeklyDigestDedupeKey("2026-11-30"));
    assert.match(activeEmail.text, /#3 of 12 ranked contributors/);
    assert.match(activeEmail.text, /Total points: 75 pts \(\+25 pts this week\)/);
    assert.match(activeEmail.text, /Fix <XSS> & layout/);
    assert.doesNotMatch(activeEmail.text, /Old issue re-synced this week/);
    assert.doesNotMatch(activeEmail.text, /Next week issue/);
    assert.doesNotMatch(activeEmail.text, /Closed issue/);
    assert.doesNotMatch(activeEmail.text, /Suspended repo issue/);
    assert.doesNotMatch(activeEmail.text, /Removed repo issue/);
    assert.doesNotMatch(activeEmail.text, /Pending repo issue/);
    assert.doesNotMatch(activeEmail.text, /Draft project issue/);
    // Unsubscribe link present and HTML escaped
    assert.match(activeEmail.html, /\/api\/v1\/unsubscribe\?token=/);
    assert.match(activeEmail.html, /Asha/);
    assert.match(activeEmail.html, /Mergio &lt;Live&gt;/);
    assert.match(activeEmail.html, /Fix &lt;XSS&gt; &amp; layout/);
    assert.doesNotMatch(activeEmail.html, /<XSS>/);

    // Batched queries (no N+1)
    assert.equal(store.queryCounts.userFindMany, 1);
    assert.equal(store.queryCounts.prefFindMany, 1);
    assert.equal(store.queryCounts.scoreEventGroupBy, 2); // total + weekly
    assert.equal(store.queryCounts.followFindMany, 1);
    assert.equal(store.queryCounts.issueFindMany, 1);

    // Completion marker written
    const marker = store.verifications.find(
      (v) => v.identifier === weeklyDigestVerificationId("2026-11-30"),
    );
    assert.equal(marker?.value, "completed");
  });

  test("reads official rank from LeaderboardSnapshotEntry during frozen or final leaderboard phase", async () => {
    const runAt = new Date("2026-12-07T02:30:00.000Z");
    let liveLoaderCalled = false;

    const store = makeWeeklyDigestMockDb({
      season: makeSeason({
        leaderboardFrozenAt: new Date("2026-12-05T00:00:00.000Z"),
        freezeSnapshotId: "snap_1",
      }),
      users: [
        {
          id: "u_snap",
          email: "snap@example.com",
          name: "Rohan",
          bannedAt: null,
          contributorApproved: true,
        },
      ],
      snapshotEntries: [
        { snapshotId: "snap_1", board: "overall", entityId: "u_snap", rank: 2, points: 90 },
      ],
      scoreEvents: [
        {
          seasonId: "season_2026",
          userId: "u_snap",
          points: 110,
          effectiveAt: new Date("2026-12-06T10:00:00.000Z"),
        },
      ],
    });

    const summary = await processWeeklyDigest(runAt, {
      db: store.db,
      loadLiveOverallRanks: async () => {
        liveLoaderCalled = true;
        return { byUserId: new Map(), rankedContributors: 0 };
      },
    });

    assert.equal(liveLoaderCalled, false);
    assert.equal(summary.queued, 1);
    assert.match(store.emails[0]!.text, /Current rank: #2 of 1 ranked contributors/);
    assert.match(store.emails[0]!.text, /Total points: 110 pts \(\+110 pts this week\)/);
  });

  test("escapes malicious HTML content and strips unsafe issue URLs", () => {
    assert.equal(sanitizeExternalUrl("javascript:alert(1)"), null);
    assert.equal(sanitizeExternalUrl("data:text/html,<script>"), null);
    assert.equal(
      sanitizeExternalUrl("https://github.com/org/repo/issues/1"),
      "https://github.com/org/repo/issues/1",
    );

    const rendered = renderWeeklyDigestEmail({
      firstName: "<script>alert(1)</script>",
      seasonName: 'Mergio "2026"',
      weekLabel: "Nov 30 – Dec 6 IST",
      rank: 1,
      rankedContributors: 10,
      totalPoints: 50,
      weeklyPoints: 20,
      issues: [
        {
          id: "iss_bad",
          number: 99,
          title: '<img src=x onerror="alert(1)">',
          url: "javascript:alert(1)",
          level: "ADVANCED",
          assigneeCount: 0,
          githubCreatedAt: new Date("2026-12-03T00:00:00.000Z"),
          repo: {
            owner: "org",
            name: "repo",
            projectId: "p1",
            project: { id: "p1", slug: "proj-1", name: "<b>Unsafe</b>" },
          },
        },
      ],
      extraIssueCount: 0,
      pointsPerLevel: { BEGINNER: 10, INTERMEDIATE: 20, ADVANCED: 40 },
      appBaseUrl: "https://mergio.in",
    });

    assert.doesNotMatch(rendered.html, /<script>/);
    assert.doesNotMatch(rendered.html, /<img/);
    assert.doesNotMatch(rendered.html, /<b>Unsafe<\/b>/);
    assert.doesNotMatch(rendered.html, /javascript:/);
    assert.match(rendered.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
    assert.match(rendered.html, /&lt;img src=x onerror=&quot;alert\(1\)&quot;&gt;/);
  });
});

describe("weekly digest restart recovery and concurrency", () => {
  test("recovers cleanly after a mid-run crash without marking completed early or creating duplicates", async () => {
    const runAt = new Date("2026-12-07T02:30:00.000Z");
    const users: MemoryUser[] = Array.from({ length: 205 }, (_, idx) => ({
      id: `u_${idx + 1}`,
      email: `user${idx + 1}@example.com`,
      name: `User ${idx + 1}`,
      bannedAt: null,
      contributorApproved: true,
    }));
    const scoreEvents: MemoryScoreEvent[] = users.map((u) => ({
      seasonId: "season_2026",
      userId: u.id,
      points: 10,
      effectiveAt: new Date("2026-12-02T10:00:00.000Z"),
    }));

    let failSecondBatch = true;
    const store = makeWeeklyDigestMockDb({
      season: makeSeason(),
      users,
      scoreEvents,
      onCreateManyEmails: (batchIdx) => {
        // Simulate crash on batch #2 after batch #1 (200 emails) already committed
        if (failSecondBatch && batchIdx === 2) {
          throw new Error("Simulated worker crash during second EmailOutbox batch");
        }
      },
    });

    await assert.rejects(
      processWeeklyDigest(runAt, {
        db: store.db,
        loadLiveOverallRanks: async () => ({ byUserId: new Map(), rankedContributors: 0 }),
      }),
      /Simulated worker crash/,
    );

    // 200 emails persisted, completion marker MUST NOT be "completed" yet
    assert.equal(store.emails.length, 200);
    const markerAfterCrash = store.verifications.find(
      (v) => v.identifier === weeklyDigestVerificationId("2026-11-30"),
    );
    assert.notEqual(markerAfterCrash?.value, "completed");

    // Second run recovers remaining 5 emails and skips the first 200 without duplicating
    failSecondBatch = false;
    const recovery = await processWeeklyDigest(new Date(runAt.getTime() + 1_000), {
      db: store.db,
      loadLiveOverallRanks: async () => ({ byUserId: new Map(), rankedContributors: 0 }),
    });

    assert.equal(recovery.status, "completed");
    assert.equal(recovery.recovered, true);
    assert.equal(recovery.queued, 5);
    assert.equal(store.emails.length, 205);

    // Third run is rejected immediately because completion marker is now set
    const third = await processWeeklyDigest(new Date(runAt.getTime() + 2_000), {
      db: store.db,
      loadLiveOverallRanks: async () => ({ byUserId: new Map(), rankedContributors: 0 }),
    });
    assert.equal(third.status, "already_completed");
    assert.equal(third.queued, 0);
    assert.equal(store.emails.length, 205);
  });

  test("reclaims an expired in-progress lease after an ungraceful worker kill", async () => {
    const runAt = new Date("2026-12-07T02:30:00.000Z");
    const store = makeWeeklyDigestMockDb({
      season: makeSeason(),
      users: [
        {
          id: "u_1",
          email: "u1@example.com",
          name: "User 1",
          bannedAt: null,
          contributorApproved: true,
        },
      ],
      scoreEvents: [
        {
          seasonId: "season_2026",
          userId: "u_1",
          points: 20,
          effectiveAt: new Date("2026-12-02T10:00:00.000Z"),
        },
      ],
      verifications: [
        {
          id: "ver_stale",
          identifier: weeklyDigestVerificationId("2026-11-30"),
          value: "in-progress:dead-worker",
          expiresAt: new Date(runAt.getTime() - 1_000),
        },
      ],
    });

    const summary = await processWeeklyDigest(runAt, {
      db: store.db,
      loadLiveOverallRanks: async () => ({ byUserId: new Map(), rankedContributors: 0 }),
    });
    assert.equal(summary.status, "completed");
    assert.equal(summary.recovered, true);
    assert.equal(summary.queued, 1);
  });

  test("only one concurrent worker processes the weekly digest", async () => {
    const runAt = new Date("2026-12-07T02:30:00.000Z");
    const store = makeWeeklyDigestMockDb({
      season: makeSeason(),
      users: [
        {
          id: "u_1",
          email: "u1@example.com",
          name: "User 1",
          bannedAt: null,
          contributorApproved: true,
        },
      ],
      scoreEvents: [
        {
          seasonId: "season_2026",
          userId: "u_1",
          points: 30,
          effectiveAt: new Date("2026-12-02T10:00:00.000Z"),
        },
      ],
    });

    const [a, b] = await Promise.all([
      processWeeklyDigest(runAt, {
        db: store.db,
        loadLiveOverallRanks: async () => ({ byUserId: new Map(), rankedContributors: 0 }),
      }),
      processWeeklyDigest(runAt, {
        db: store.db,
        loadLiveOverallRanks: async () => ({ byUserId: new Map(), rankedContributors: 0 }),
      }),
    ]);

    const statuses = [a.status, b.status].sort();
    assert.equal(statuses.includes("completed"), true);
    assert.equal(
      statuses.some((s) => s === "in_progress" || s === "already_completed"),
      true,
    );
    assert.equal(store.emails.length, 1);
  });
});
