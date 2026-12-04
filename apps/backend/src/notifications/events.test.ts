import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { EmailKind, EmailOutbox, EmailTemplate, Notification, NotificationPreference } from "@repo/db";
import type { NotificationEventDbClient } from "./events";
import {
  notifyBadgeEarnedEvent,
  notifyPrInvalidatedEvent,
  notifyPrScoredEvent,
} from "./events";
import { notifyPullRequestOutcome } from "../scoring/score-pr";
import { notifyNewlyEarnedBadges } from "../scoring/badges";

function makeEventDb(options?: {
  withRowLock?: boolean;
  onRowLock?: (userId: string) => void;
}) {
  const notifications: Notification[] = [];
  const emails: EmailOutbox[] = [];
  const preferences = new Map<string, NotificationPreference>();
  const templates = new Map<string, EmailTemplate>();
  const users = new Map<string, { id: string; email: string; name: string; bannedAt: Date | null }>([
    ["u_1", { id: "u_1", email: "dev@example.com", name: "Aryav Singh", bannedAt: null }],
    ["user_active", { id: "user_active", email: "active@example.com", name: "Active User", bannedAt: null }],
    [
      "user_banned",
      {
        id: "user_banned",
        email: "banned@example.com",
        name: "Banned User",
        bannedAt: new Date("2026-12-01T00:00:00.000Z"),
      },
    ],
  ]);
  let seq = 0;

  const txDb = {
    user: {
      async findUnique(args: { where: { id: string } }) {
        return users.get(args.where.id) ?? null;
      },
    },
    ...(options?.withRowLock
      ? {
          async $queryRaw(_strings: TemplateStringsArray, ...values: unknown[]) {
            const userId = String(values[0] ?? "");
            options?.onRowLock?.(userId);
            return [{ "?column?": 1 }];
          },
        }
      : {}),
    notification: {
      async create(args: {
        data: {
          userId: string;
          category: string;
          title: string;
          body: string;
          href?: string | null;
          dedupeKey?: string | null;
        };
      }) {
        if (
          args.data.dedupeKey &&
          notifications.some(
            (r) => r.userId === args.data.userId && r.dedupeKey === args.data.dedupeKey,
          )
        ) {
          throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
        }
        const row: Notification = {
          id: `n_${++seq}`,
          userId: args.data.userId,
          category: args.data.category,
          title: args.data.title,
          body: args.data.body,
          href: args.data.href ?? null,
          dedupeKey: args.data.dedupeKey ?? null,
          readAt: null,
          createdAt: new Date(),
        };
        notifications.push(row);
        return row;
      },
      async createManyAndReturn(args: {
        data: Array<{
          userId: string;
          category: string;
          title: string;
          body: string;
          href?: string | null;
          dedupeKey?: string | null;
        }>;
        skipDuplicates?: boolean;
      }) {
        const created: Notification[] = [];
        for (const d of args.data) {
          if (
            args.skipDuplicates &&
            d.dedupeKey &&
            notifications.some((r) => r.userId === d.userId && r.dedupeKey === d.dedupeKey)
          ) {
            continue;
          }
          created.push(await this.create({ data: d }));
        }
        return created;
      },
    },
    notificationPreference: {
      async findUnique(args: { where: { userId_category: { userId: string; category: string } } }) {
        return (
          preferences.get(
            `${args.where.userId_category.userId}:${args.where.userId_category.category}`,
          ) ?? null
        );
      },
    },
    emailTemplate: {
      async findUnique(args: { where: { key: string } }) {
        return templates.get(args.where.key) ?? null;
      },
    },
    emailOutbox: {
      async create(args: {
        data: {
          toEmail: string;
          toUserId: string | null;
          category: string;
          templateKey?: string | null;
          kind?: EmailKind;
          unsubscribeUrl?: string | null;
          announcementId?: string | null;
          invitationId?: string | null;
          subject: string;
          text: string;
          html: string;
          dedupeKey?: string | null;
        };
      }) {
        if (
          args.data.dedupeKey &&
          args.data.toUserId &&
          emails.some(
            (r) => r.toUserId === args.data.toUserId && r.dedupeKey === args.data.dedupeKey,
          )
        ) {
          throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
        }
        const now = new Date();
        const row: EmailOutbox = {
          id: `e_${++seq}`,
          toEmail: args.data.toEmail,
          toUserId: args.data.toUserId,
          category: args.data.category,
          templateKey: args.data.templateKey ?? null,
          kind: args.data.kind ?? "TRANSACTIONAL",
          unsubscribeUrl: args.data.unsubscribeUrl ?? null,
          announcementId: args.data.announcementId ?? null,
          invitationId: args.data.invitationId ?? null,
          subject: args.data.subject,
          text: args.data.text,
          html: args.data.html,
          dedupeKey: args.data.dedupeKey ?? null,
          status: "PENDING",
          attempts: 0,
          lastError: null,
          lockedAt: null,
          nextAttemptAt: now,
          sentAt: null,
          createdAt: now,
          updatedAt: now,
        };
        emails.push(row);
        return row;
      },
      async createManyAndReturn(args: {
        data: Array<{
          toEmail: string;
          toUserId: string | null;
          category: string;
          templateKey?: string | null;
          kind?: EmailKind;
          unsubscribeUrl?: string | null;
          announcementId?: string | null;
          invitationId?: string | null;
          subject: string;
          text: string;
          html: string;
          dedupeKey?: string | null;
        }>;
        skipDuplicates?: boolean;
      }) {
        const created: EmailOutbox[] = [];
        for (const d of args.data) {
          if (
            args.skipDuplicates &&
            d.dedupeKey &&
            d.toUserId &&
            emails.some((r) => r.toUserId === d.toUserId && r.dedupeKey === d.dedupeKey)
          ) {
            continue;
          }
          created.push(await this.create({ data: d }));
        }
        return created;
      },
    },
  };

  const db = {
    ...txDb,
    async $transaction<T>(fn: (tx: typeof txDb) => Promise<T>): Promise<T> {
      return fn(txDb);
    },
  };

  return {
    notifications,
    emails,
    preferences,
    templates,
    users,
    db: db as unknown as NotificationEventDbClient,
  };
}

describe("backend scoring and badge event notifications", () => {
  const user = { id: "u_1", email: "dev@example.com", name: "Aryav Singh", bannedAt: null };

  test("notifyPrScoredEvent creates in-app notification + queued email and prevents duplicates", async () => {
    const store = makeEventDb();

    const first = await notifyPrScoredEvent(
      {
        user,
        pullRequestId: "pr_101",
        prNumber: 101,
        prTitle: "Add caching layer",
        repoFullName: "mergio/app",
        points: 25,
        notes: ["Intermediate"],
      },
      store.db,
    );
    const repeat = await notifyPrScoredEvent(
      {
        user,
        pullRequestId: "pr_101",
        prNumber: 101,
        prTitle: "Add caching layer",
        repoFullName: "mergio/app",
        points: 25,
      },
      store.db,
    );

    assert.equal(first.inApp.created, true);
    assert.ok(first.emailId);
    assert.equal(repeat.inApp.created, false);
    assert.equal(repeat.emailId, null);
    assert.equal(store.notifications.length, 1);
    assert.equal(store.emails.length, 1);
    assert.equal(store.emails[0]?.category, "pr-scored");
  });

  test("notifyPrInvalidatedEvent uses reason-specific dedupeKey and respects muted email", async () => {
    const store = makeEventDb();
    store.preferences.set("u_1:pr-invalidated", {
      id: "p_1",
      userId: "u_1",
      category: "pr-invalidated",
      inAppEnabled: true,
      emailEnabled: false,
      updatedAt: new Date(),
    });

    const first = await notifyPrInvalidatedEvent(
      {
        user,
        pullRequestId: "pr_202",
        prNumber: 202,
        prTitle: "Spam change",
        repoFullName: "mergio/app",
        reason: "INVALID_LABEL",
      },
      store.db,
    );
    assert.equal(first.inApp.created, true);
    assert.equal(first.emailMuted, true);
    assert.equal(first.emailId, null);
    assert.equal(store.emails.length, 0);

    const sameReasonRepeat = await notifyPrInvalidatedEvent(
      {
        user,
        pullRequestId: "pr_202",
        prNumber: 202,
        prTitle: "Spam change",
        repoFullName: "mergio/app",
        reason: "INVALID_LABEL",
      },
      store.db,
    );
    assert.equal(sameReasonRepeat.inApp.created, false);
  });

  test("notifyBadgeEarnedEvent creates notification + email once per season badge", async () => {
    const store = makeEventDb();

    const first = await notifyBadgeEarnedEvent(
      {
        user,
        seasonId: "season_1",
        badgeKey: "first-merge",
        badgeName: "First Merge",
        badgeDescription: "Merged your first pull request",
      },
      store.db,
    );
    const repeat = await notifyBadgeEarnedEvent(
      {
        user,
        seasonId: "season_1",
        badgeKey: "first-merge",
        badgeName: "First Merge",
        badgeDescription: "Merged your first pull request",
      },
      store.db,
    );

    assert.equal(first.inApp.created, true);
    assert.ok(first.emailId);
    assert.equal(repeat.inApp.created, false);
    assert.equal(repeat.emailId, null);
    assert.equal(store.notifications[0]?.category, "badge-earned");
    assert.equal(store.emails[0]?.category, "badge-earned");
  });

  test("suppresses in-app notifications and transactional emails for banned users while allowing active users", async () => {
    const store = makeEventDb();
    const bannedUser = {
      ...user,
      id: "user_banned",
      email: "banned@example.com",
      bannedAt: new Date("2026-12-01T00:00:00.000Z"),
    };
    const activeUser = {
      ...user,
      id: "user_active",
      email: "active@example.com",
      bannedAt: null,
    };

    const scoredBanned = await notifyPrScoredEvent(
      {
        user: bannedUser,
        pullRequestId: "pr_b1",
        prNumber: 1,
        prTitle: "Fix",
        repoFullName: "mergio/app",
        points: 10,
      },
      store.db,
    );
    const invalidatedBanned = await notifyPrInvalidatedEvent(
      {
        user: bannedUser,
        pullRequestId: "pr_b2",
        prNumber: 2,
        prTitle: "Bad",
        repoFullName: "mergio/app",
        reason: "INVALID_LABEL",
      },
      store.db,
    );
    const badgeBanned = await notifyBadgeEarnedEvent(
      {
        user: bannedUser,
        seasonId: "season_1",
        badgeKey: "first-merge",
        badgeName: "First Merge",
        badgeDescription: "Merged your first PR",
      },
      store.db,
    );

    assert.equal(scoredBanned.inApp.created, false);
    assert.equal(scoredBanned.emailId, null);
    assert.equal(invalidatedBanned.inApp.created, false);
    assert.equal(invalidatedBanned.emailId, null);
    assert.equal(badgeBanned.inApp.created, false);
    assert.equal(badgeBanned.emailId, null);
    assert.equal(store.notifications.length, 0);
    assert.equal(store.emails.length, 0);

    const scoredActive = await notifyPrScoredEvent(
      {
        user: activeUser,
        pullRequestId: "pr_a1",
        prNumber: 3,
        prTitle: "Feature",
        repoFullName: "mergio/app",
        points: 20,
      },
      store.db,
    );
    assert.equal(scoredActive.inApp.created, true);
    assert.ok(scoredActive.emailId);
    assert.equal(store.notifications.length, 1);
    assert.equal(store.emails.length, 1);
  });

  test("score-pr and badges notification dispatchers enforce live locked eligibility checks", async () => {
    const store = makeEventDb({ withRowLock: true });

    // Stale caller snapshot with bannedAt: null MUST still be blocked when DB row is banned
    const staleScored = await notifyPrScoredEvent(
      {
        user: { id: "user_banned", email: "banned@example.com", name: "Banned", bannedAt: null },
        pullRequestId: "pr_stale",
        prNumber: 9,
        prTitle: "Stale bypass test",
        repoFullName: "mergio/app",
        points: 10,
      },
      store.db,
    );
    assert.equal(staleScored.inApp.created, false);
    assert.equal(staleScored.emailId, null);

    // Direct caller: notifyPullRequestOutcome (SCORED + INVALIDATED)
    await notifyPullRequestOutcome(
      {
        authorId: "user_banned",
        pullRequestId: "pr_s1",
        prNumber: 11,
        prTitle: "PR 11",
        repoFullName: "mergio/app",
        status: "SCORED",
        points: 15,
      },
      store.db,
    );
    await notifyPullRequestOutcome(
      {
        authorId: "user_missing",
        pullRequestId: "pr_s2",
        prNumber: 12,
        prTitle: "PR 12",
        repoFullName: "mergio/app",
        status: "INVALIDATED",
        points: 0,
        reason: "INVALID_LABEL",
      },
      store.db,
    );
    assert.equal(store.notifications.length, 0);
    assert.equal(store.emails.length, 0);

    // Direct caller: notifyNewlyEarnedBadges
    await notifyNewlyEarnedBadges(
      {
        userId: "user_banned",
        seasonId: "season_1",
        newlyEarned: [{ key: "first-merge", name: "First Merge", description: "Merged PR" }],
      },
      store.db,
    );
    assert.equal(store.notifications.length, 0);
    assert.equal(store.emails.length, 0);

    // Simulate race: user is banned after initial findUnique in notifyPullRequestOutcome, before tx FOR SHARE lock
    const raceStore = makeEventDb({
      withRowLock: true,
      onRowLock: (userId) => {
        const existing = raceStore.users.get(userId);
        if (existing) {
          raceStore.users.set(userId, { ...existing, bannedAt: new Date("2026-12-01T01:00:00Z") });
        }
      },
    });
    await notifyPullRequestOutcome(
      {
        authorId: "user_active",
        pullRequestId: "pr_race",
        prNumber: 13,
        prTitle: "PR 13",
        repoFullName: "mergio/app",
        status: "SCORED",
        points: 25,
      },
      raceStore.db,
    );
    assert.equal(raceStore.notifications.length, 0);
    assert.equal(raceStore.emails.length, 0);

    // Active non-banned user receives notifications from both direct callers
    await notifyPullRequestOutcome(
      {
        authorId: "user_active",
        pullRequestId: "pr_ok",
        prNumber: 14,
        prTitle: "PR 14",
        repoFullName: "mergio/app",
        status: "SCORED",
        points: 30,
      },
      store.db,
    );
    await notifyNewlyEarnedBadges(
      {
        userId: "user_active",
        seasonId: "season_1",
        newlyEarned: [{ key: "first-merge", name: "First Merge", description: "Merged PR" }],
      },
      store.db,
    );
    assert.equal(store.notifications.length, 2);
    assert.equal(store.emails.length, 2);
  });

  test("eventSequence generates distinct notifications across re-scoring cycles while deduplicating same-cycle repeats", async () => {
    const store = makeEventDb();

    const s1 = await notifyPrScoredEvent(
      {
        user,
        pullRequestId: "pr_cycle",
        prNumber: 50,
        prTitle: "Cycle PR",
        repoFullName: "mergio/app",
        points: 25,
        eventSequence: 0,
      },
      store.db,
    );
    const s1Dup = await notifyPrScoredEvent(
      {
        user,
        pullRequestId: "pr_cycle",
        prNumber: 50,
        prTitle: "Cycle PR",
        repoFullName: "mergio/app",
        points: 25,
        eventSequence: 0,
      },
      store.db,
    );
    const inv1 = await notifyPrInvalidatedEvent(
      {
        user,
        pullRequestId: "pr_cycle",
        prNumber: 50,
        prTitle: "Cycle PR",
        repoFullName: "mergio/app",
        reason: "INVALID_LABEL",
        eventSequence: 1,
      },
      store.db,
    );
    const s2 = await notifyPrScoredEvent(
      {
        user,
        pullRequestId: "pr_cycle",
        prNumber: 50,
        prTitle: "Cycle PR",
        repoFullName: "mergio/app",
        points: 25,
        eventSequence: 2,
      },
      store.db,
    );

    assert.equal(s1.inApp.created, true);
    assert.equal(s1Dup.inApp.created, false);
    assert.equal(s1Dup.emailId, null);
    assert.equal(inv1.inApp.created, true);
    assert.equal(s2.inApp.created, true);
    assert.equal(store.notifications.length, 3);
    assert.equal(store.emails.length, 3);
    assert.deepEqual(
      store.notifications.map((n) => n.dedupeKey),
      ["pr-scored:pr_cycle:ev0", "pr-invalidated:pr_cycle:INVALID_LABEL:ev1", "pr-scored:pr_cycle:ev2"],
    );
  });

  test("honors organizer-customized and disabled EmailTemplate overrides via @repo/email", async () => {
    const store = makeEventDb();
    store.templates.set("pr.scored", {
      key: "pr.scored",
      subject: "Custom scored: {{repo}}#{{prNumber}}",
      body: "Hi {{firstName}}, you scored {{points}}!",
      enabled: true,
      updatedById: "org_1",
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    const customRes = await notifyPrScoredEvent(
      {
        user,
        pullRequestId: "pr_tpl_1",
        prNumber: 77,
        prTitle: "Custom tpl",
        repoFullName: "mergio/app",
        points: 40,
      },
      store.db,
    );
    assert.equal(customRes.inApp.created, true);
    assert.ok(customRes.emailId);
    assert.equal(store.emails[0]?.subject, "Custom scored: mergio/app#77");
    assert.equal(store.emails[0]?.templateKey, "pr.scored");

    // Disabled template still creates in-app notification but skips queuing email
    store.templates.set("pr.scored", {
      key: "pr.scored",
      subject: "Disabled",
      body: "Disabled body",
      enabled: false,
      updatedById: "org_1",
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    const disabledRes = await notifyPrScoredEvent(
      {
        user,
        pullRequestId: "pr_tpl_2",
        prNumber: 78,
        prTitle: "Disabled tpl",
        repoFullName: "mergio/app",
        points: 10,
      },
      store.db,
    );
    assert.equal(disabledRes.inApp.created, true);
    assert.equal(disabledRes.emailId, null);
    assert.equal(store.emails.length, 1);
  });
});
