import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, describe, test } from "node:test";
import { prisma } from "@repo/db";
import { queueEmail } from "@repo/db/email";
import { notifyAndQueueEmail, notifyUser } from "@repo/db/notifications";
import { scorePullRequest } from "../scoring/score-pr";

const RUN_ID = `pg_f13_${randomUUID().slice(0, 8)}`;

describe("F-13 notification and scoring PostgreSQL integration regressions", () => {
  const createdUserIds: string[] = [];
  const createdSeasonIds: string[] = [];

  after(async () => {
    if (createdUserIds.length > 0) {
      await prisma.emailOutbox.deleteMany({ where: { toUserId: { in: createdUserIds } } });
      await prisma.notification.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.notificationPreference.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.syncJob.deleteMany({
        where: {
          OR: [
            ...createdUserIds.map((id) => ({ dedupeKey: { contains: id } })),
            ...createdSeasonIds.map((id) => ({ dedupeKey: { contains: id } })),
          ],
        },
      });
    }
    if (createdSeasonIds.length > 0) {
      await prisma.scoreEvent.deleteMany({ where: { seasonId: { in: createdSeasonIds } } });
      await prisma.userBadge.deleteMany({ where: { seasonId: { in: createdSeasonIds } } });
      await prisma.pullRequest.deleteMany({ where: { seasonId: { in: createdSeasonIds } } });
      await prisma.projectRepo.deleteMany({
        where: { project: { seasonId: { in: createdSeasonIds } } },
      });
      await prisma.project.deleteMany({ where: { seasonId: { in: createdSeasonIds } } });
      await prisma.season.deleteMany({ where: { id: { in: createdSeasonIds } } });
    }
    if (createdUserIds.length > 0) {
      await prisma.registration.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.account.deleteMany({ where: { userId: { in: createdUserIds } } });
      await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
    }
    await prisma.$disconnect();
  });

  test("duplicate notification and email inserts inside a Postgres transaction never cause 25P02 aborts", async () => {
    const userId = `${RUN_ID}_tx_user`;
    createdUserIds.push(userId);

    await prisma.user.create({
      data: {
        id: userId,
        name: "PG Tx User",
        email: `${userId}@example.test`,
        githubLogin: `${RUN_ID}_txu`,
      },
    });

    const outcome = await prisma.$transaction(async (tx) => {
      // 1. Duplicate notification in the same transaction
      const n1 = await notifyUser(tx, {
        userId,
        category: "announcement",
        title: "Notice 1",
        body: "Body 1",
        dedupeKey: `${RUN_ID}:notif:dup`,
      });
      const n2 = await notifyUser(tx, {
        userId,
        category: "announcement",
        title: "Notice 1 duplicate",
        body: "Should safely skip",
        dedupeKey: `${RUN_ID}:notif:dup`,
      });

      // 2. Duplicate queueEmail in the same transaction
      const e1 = await queueEmail(tx, {
        toEmail: `${userId}@example.test`,
        toUserId: userId,
        category: "announcement",
        subject: "Email 1",
        text: "Email body",
        html: "<p>Email body</p>",
        dedupeKey: `${RUN_ID}:email:dup`,
      });
      const e2 = await queueEmail(tx, {
        toEmail: `${userId}@example.test`,
        toUserId: userId,
        category: "announcement",
        subject: "Email 1 duplicate",
        text: "Should safely skip",
        html: "<p>Should safely skip</p>",
        dedupeKey: `${RUN_ID}:email:dup`,
      });

      // 3. Duplicate notifyAndQueueEmail where both notification and email collide, followed by another DB query
      const combo1 = await notifyAndQueueEmail(tx, {
        userId,
        category: "pr-scored",
        title: "PR #1 scored",
        body: "First",
        href: "/dashboard",
        dedupeKey: `${RUN_ID}:combo:dup`,
        email: {
          toEmail: `${userId}@example.test`,
          subject: "PR #1",
          text: "First",
          html: "<p>First</p>",
        },
      });
      const comboDup = await notifyAndQueueEmail(tx, {
        userId,
        category: "pr-scored",
        title: "PR #1 scored again",
        body: "Duplicate",
        href: "/dashboard",
        dedupeKey: `${RUN_ID}:combo:dup`,
        email: {
          toEmail: `${userId}@example.test`,
          subject: "PR #1",
          text: "Duplicate",
          html: "<p>Duplicate</p>",
        },
      });

      // Surrounding transaction query must still execute cleanly (no 25P02 abort)
      const persistedNotifs = await tx.notification.count({ where: { userId } });
      const persistedEmails = await tx.emailOutbox.count({ where: { toUserId: userId } });

      return { n1, n2, e1, e2, combo1, comboDup, persistedNotifs, persistedEmails };
    });

    assert.equal(outcome.n1.created, true);
    assert.equal(outcome.n2.created, false);
    assert.ok(outcome.e1);
    assert.equal(outcome.e2, null);
    assert.equal(outcome.combo1.inApp.created, true);
    assert.ok(outcome.combo1.emailId);
    assert.equal(outcome.comboDup.inApp.created, false);
    assert.equal(outcome.comboDup.emailId, null);
    assert.equal(outcome.persistedNotifs, 2);
    assert.equal(outcome.persistedEmails, 2);
  });

  test("non-duplicate Postgres errors (FK P2003 and NOT NULL) propagate instead of being swallowed by skipDuplicates", async () => {
    const userId = `${RUN_ID}_err_user`;
    createdUserIds.push(userId);

    await prisma.user.create({
      data: {
        id: userId,
        name: "Error Prop User",
        email: `${userId}@example.test`,
        githubLogin: `${RUN_ID}_erru`,
      },
    });

    // 1. queueEmail FK violation (toUserId missing in User table)
    await assert.rejects(
      prisma.$transaction((tx) =>
        queueEmail(tx, {
          toEmail: "missing@example.test",
          toUserId: `${RUN_ID}_nonexistent_fk_user`,
          category: "pr-scored",
          subject: "Should fail FK",
          text: "body",
          html: "<p>body</p>",
          dedupeKey: `${RUN_ID}:fk:email`,
        }),
      ),
      /Foreign key constraint|P2003/i,
    );

    // 2. queueEmail NOT NULL / required field violation
    await assert.rejects(
      prisma.$transaction((tx) =>
        queueEmail(tx, {
          toEmail: `${userId}@example.test`,
          toUserId: userId,
          category: "pr-scored",
          subject: null as unknown as string,
          text: "body",
          html: "<p>body</p>",
          dedupeKey: `${RUN_ID}:notnull:email`,
        }),
      ),
      /Invalid|null|constraint|23502/i,
    );

    // 3. notifyUser FK violation against real Prisma notification.createManyAndReturn (user deleted after lookup)
    await assert.rejects(
      prisma.$transaction(async (tx) => {
        const raceClient = {
          user: {
            async findUnique() {
              return { bannedAt: null };
            },
          },
          notificationPreference: tx.notificationPreference,
          notification: tx.notification,
          $queryRaw: tx.$queryRaw.bind(tx),
          $executeRaw: tx.$executeRaw.bind(tx),
        };
        return notifyUser(raceClient as unknown as Parameters<typeof notifyUser>[0], {
          userId: `${RUN_ID}_deleted_mid_tx_user`,
          category: "pr-scored",
          title: "Should fail FK",
          body: "body",
          dedupeKey: `${RUN_ID}:fk:notif`,
        });
      }),
      /Foreign key constraint|P2003/i,
    );

    // 4. notifyUser NOT NULL / required field violation
    await assert.rejects(
      prisma.$transaction((tx) =>
        notifyUser(tx, {
          userId,
          category: "pr-scored",
          title: null as unknown as string,
          body: "body",
          dedupeKey: `${RUN_ID}:notnull:notif`,
        }),
      ),
      /Invalid|null|constraint|23502/i,
    );
  });

  test("PR SCORED -> INVALIDATED -> SCORED -> INVALIDATED notifies each transition once, ignores same-state repeats, and handles concurrent scoring", async () => {
    const userId = `${RUN_ID}_pr_user`;
    const orgId = `${RUN_ID}_pr_org`;
    const seasonId = `${RUN_ID}_season`;
    const projectId = `${RUN_ID}_project`;
    const repoId = `${RUN_ID}_repo`;
    const prId = `${RUN_ID}_pr_cycle`;
    const prConcurrentId = `${RUN_ID}_pr_race`;

    createdUserIds.push(userId, orgId);
    createdSeasonIds.push(seasonId);

    await prisma.user.createMany({
      data: [
        {
          id: userId,
          name: "PR Cycle User",
          email: `${userId}@example.test`,
          githubLogin: `${RUN_ID}_pru`,
        },
        {
          id: orgId,
          name: "PR Org",
          email: `${orgId}@example.test`,
          githubLogin: `${RUN_ID}_pro`,
          isAdmin: true,
        },
      ],
    });
    await prisma.account.create({
      data: {
        id: `${RUN_ID}_acc`,
        accountId: `7700${Math.floor(Math.random() * 100000)}`,
        providerId: "github",
        userId,
      },
    });
    await prisma.registration.create({
      data: {
        id: `${RUN_ID}_reg_c`,
        userId,
        role: "CONTRIBUTOR",
        status: "APPROVED",
      },
    });
    await prisma.season.create({
      data: {
        id: seasonId,
        slug: `${RUN_ID}-season`,
        name: "PG Integration Season",
        isActive: false,
        codingStartsAt: new Date("2026-11-01T00:00:00Z"),
        codingEndsAt: new Date("2026-12-31T23:59:59Z"),
      },
    });
    await prisma.project.create({
      data: {
        id: projectId,
        seasonId,
        ownerId: orgId,
        slug: `${RUN_ID}-proj`,
        name: "PG Integration Project",
        description: "Test",
        techStack: ["TypeScript"],
        difficultyEasy: 50,
        difficultyMedium: 50,
        difficultyHard: 0,
        license: "MIT",
        status: "APPROVED",
      },
    });
    await prisma.projectRepo.create({
      data: {
        id: repoId,
        projectId,
        githubRepoId: BigInt(991000 + Math.floor(Math.random() * 1000)),
        owner: "pg-org",
        name: "pg-repo",
        approval: "APPROVED",
        trackingStatus: "ACTIVE",
        defaultBranch: "main",
      },
    });

    const mergedAt = new Date("2026-11-20T10:00:00Z");
    await prisma.pullRequest.createMany({
      data: [
        {
          id: prId,
          repoId,
          seasonId,
          githubId: BigInt(91001),
          number: 11,
          title: "Lifecycle PR",
          url: "https://github.com/pg-org/pg-repo/pull/11",
          authorGithubId: BigInt(77001),
          authorLogin: `${RUN_ID}_pru`,
          authorId: userId,
          state: "MERGED",
          baseRef: "main",
          labels: ["wos", "level:intermediate"],
          linkedIssueNumbers: [],
          linkedIssueLabels: [],
          changedLines: 25,
          mergedAt,
          mergedByGithubId: BigInt(999),
          githubCreatedAt: new Date("2026-11-20T09:00:00Z"),
          githubUpdatedAt: mergedAt,
        },
        {
          id: prConcurrentId,
          repoId,
          seasonId,
          githubId: BigInt(91002),
          number: 12,
          title: "Concurrent PR",
          url: "https://github.com/pg-org/pg-repo/pull/12",
          authorGithubId: BigInt(77001),
          authorLogin: `${RUN_ID}_pru`,
          authorId: userId,
          state: "MERGED",
          baseRef: "main",
          labels: ["wos", "level:beginner"],
          linkedIssueNumbers: [],
          linkedIssueLabels: [],
          changedLines: 15,
          mergedAt: new Date("2026-11-21T10:00:00Z"),
          mergedByGithubId: BigInt(999),
          githubCreatedAt: new Date("2026-11-21T09:00:00Z"),
          githubUpdatedAt: new Date("2026-11-21T10:00:00Z"),
        },
      ],
    });

    // 1. Initial SCORED + repeated same-state call
    await scorePullRequest(prId, new Date("2026-11-20T10:05:00Z"));
    await scorePullRequest(prId, new Date("2026-11-20T10:06:00Z"));

    let scoredNotifs = await prisma.notification.findMany({
      where: { userId, category: "pr-scored" },
    });
    assert.equal(scoredNotifs.length, 1);

    // 2. INVALIDATED + repeated same-state call
    await prisma.pullRequest.update({
      where: { id: prId },
      data: { labels: ["wos", "level:intermediate", "wos:invalid"] },
    });
    await scorePullRequest(prId, new Date("2026-11-20T11:05:00Z"));
    await scorePullRequest(prId, new Date("2026-11-20T11:06:00Z"));

    let invalidNotifs = await prisma.notification.findMany({
      where: { userId, category: "pr-invalidated" },
    });
    assert.equal(invalidNotifs.length, 1);

    // 3. Re-SCORED + repeated same-state call -> must generate a NEW pr-scored notification & email
    await prisma.pullRequest.update({
      where: { id: prId },
      data: { labels: ["wos", "level:intermediate"] },
    });
    await scorePullRequest(prId, new Date("2026-11-20T12:05:00Z"));
    await scorePullRequest(prId, new Date("2026-11-20T12:06:00Z"));

    scoredNotifs = await prisma.notification.findMany({
      where: { userId, category: "pr-scored" },
      orderBy: { createdAt: "asc" },
    });
    assert.equal(scoredNotifs.length, 2);
    assert.notEqual(scoredNotifs[0]?.dedupeKey, scoredNotifs[1]?.dedupeKey);

    // 4. Second INVALIDATED + repeated same-state call -> must generate a NEW pr-invalidated notification & email
    await prisma.pullRequest.update({
      where: { id: prId },
      data: { labels: ["wos", "level:intermediate", "wos:invalid"] },
    });
    await scorePullRequest(prId, new Date("2026-11-20T13:05:00Z"));
    await scorePullRequest(prId, new Date("2026-11-20T13:06:00Z"));

    invalidNotifs = await prisma.notification.findMany({
      where: { userId, category: "pr-invalidated" },
      orderBy: { createdAt: "asc" },
    });
    assert.equal(invalidNotifs.length, 2);
    assert.notEqual(invalidNotifs[0]?.dedupeKey, invalidNotifs[1]?.dedupeKey);

    const lifecycleEmails = await prisma.emailOutbox.findMany({
      where: {
        toUserId: userId,
        category: { in: ["pr-scored", "pr-invalidated"] },
      },
    });
    assert.equal(lifecycleEmails.length, 4);

    // 5. Concurrent scorePullRequest() calls on the same PR must emit exactly 1 notification & 1 email
    await Promise.all([
      scorePullRequest(prConcurrentId, new Date("2026-11-21T10:05:00Z")),
      scorePullRequest(prConcurrentId, new Date("2026-11-21T10:05:00Z")),
    ]);

    const raceNotifs = await prisma.notification.findMany({
      where: {
        userId,
        category: "pr-scored",
        href: `/dashboard/prs?pr=${prConcurrentId}`,
      },
    });
    const raceEmails = await prisma.emailOutbox.findMany({
      where: {
        toUserId: userId,
        category: "pr-scored",
        dedupeKey: { startsWith: `pr-scored:${prConcurrentId}:` },
      },
    });
    assert.equal(raceNotifs.length, 1);
    assert.equal(raceEmails.length, 1);
  });
});
