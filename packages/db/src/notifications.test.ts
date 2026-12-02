import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Notification, NotificationPreference } from "./index";
import { NOTIFICATION_CATEGORIES } from "./notification-categories";
import {
  getNotificationPreferences,
  isEligibleNotificationRecipient,
  isInAppNotificationEnabled,
  mergeNotificationPreferences,
  notifyDisputeUpdate,
  notifyUser,
  registrationDecisionDedupeKey,
  updateNotificationPreferences,
  type NotificationDbClient,
} from "./notifications";

function makeMemoryDb(options?: {
  withTransaction?: boolean;
  withRowLock?: boolean;
  failUserLookup?: boolean;
  onRowLock?: (userId: string) => void;
}) {
  const notifications: Notification[] = [];
  const preferences = new Map<string, NotificationPreference>();
  const users = new Map<string, { bannedAt: Date | null }>([
    ["user_1", { bannedAt: null }],
    ["user_2", { bannedAt: null }],
    ["user_active", { bannedAt: null }],
    ["user_banned", { bannedAt: new Date("2026-12-01T00:00:00Z") }],
  ]);
  let seq = 0;
  let userLookupCount = 0;
  let rowLockCount = 0;
  let transactionCount = 0;

  const txClient = {
    user: {
      async findUnique(args: { where: { id: string } }) {
        userLookupCount += 1;
        if (options?.failUserLookup) {
          throw new Error("Simulated user eligibility lookup failure");
        }
        return users.get(args.where.id) ?? null;
      },
    },
    ...(options?.withRowLock
      ? {
          async $queryRaw(_strings: TemplateStringsArray, ...values: unknown[]) {
            rowLockCount += 1;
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
            (row) =>
              row.userId === args.data.userId && row.dedupeKey === args.data.dedupeKey,
          )
        ) {
          throw Object.assign(new Error("Unique constraint failed"), { code: "P2002" });
        }
        const row: Notification = {
          id: `notif_${++seq}`,
          userId: args.data.userId,
          category: args.data.category,
          title: args.data.title,
          body: args.data.body,
          href: args.data.href ?? null,
          dedupeKey: args.data.dedupeKey ?? null,
          readAt: null,
          createdAt: new Date(1_700_000_000_000 + seq * 1_000),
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
        for (const item of args.data) {
          if (
            args.skipDuplicates &&
            item.dedupeKey &&
            notifications.some(
              (row) => row.userId === item.userId && row.dedupeKey === item.dedupeKey,
            )
          ) {
            continue;
          }
          const row = await this.create({ data: item });
          created.push(row);
        }
        return created;
      },
    },
    notificationPreference: {
      async findMany(args: { where: { userId: string } }) {
        return [...preferences.values()].filter((row) => row.userId === args.where.userId);
      },
      async findUnique(args: { where: { userId_category: { userId: string; category: string } } }) {
        const key = `${args.where.userId_category.userId}:${args.where.userId_category.category}`;
        return preferences.get(key) ?? null;
      },
      async upsert(args: {
        where: { userId_category: { userId: string; category: string } };
        create: {
          userId: string;
          category: string;
          inAppEnabled: boolean;
          emailEnabled: boolean;
        };
        update: { inAppEnabled: boolean; emailEnabled: boolean };
      }) {
        const key = `${args.where.userId_category.userId}:${args.where.userId_category.category}`;
        const existing = preferences.get(key);
        const row: NotificationPreference = existing
          ? {
              ...existing,
              inAppEnabled: args.update.inAppEnabled,
              emailEnabled: args.update.emailEnabled,
              updatedAt: new Date(),
            }
          : {
              id: `pref_${++seq}`,
              userId: args.create.userId,
              category: args.create.category,
              inAppEnabled: args.create.inAppEnabled,
              emailEnabled: args.create.emailEnabled,
              updatedAt: new Date(),
            };
        preferences.set(key, row);
        return row;
      },
    },
  };

  const client = options?.withTransaction
    ? {
        ...txClient,
        async $transaction<T>(fn: (tx: typeof txClient) => Promise<T>): Promise<T> {
          transactionCount += 1;
          return fn(txClient);
        },
      }
    : txClient;

  return {
    notifications,
    preferences,
    users,
    stats: () => ({ userLookupCount, rowLockCount, transactionCount }),
    client: client as unknown as NotificationDbClient,
  };
}

describe("notification creation and deduplication", () => {
  test("creates an in-app notification when the category is unmuted by default", async () => {
    const db = makeMemoryDb();
    const result = await notifyUser(db.client, {
      userId: "user_1",
      category: "pr-scored",
      title: "PR #42 scored",
      body: "You earned 25 points.",
      href: "/dashboard/prs",
      dedupeKey: "pr-scored:pr_42",
    });

    assert.equal(result.created, true);
    assert.equal(result.muted, false);
    assert.equal(result.notification?.userId, "user_1");
    assert.equal(db.notifications.length, 1);
  });

  test("deduplicates notifications with the same dedupeKey", async () => {
    const db = makeMemoryDb();
    const first = await notifyUser(db.client, {
      userId: "user_1",
      category: "badge-earned",
      title: "Badge unlocked",
      body: "First Merge",
      dedupeKey: "badge:user_1:first-merge",
    });
    const second = await notifyUser(db.client, {
      userId: "user_1",
      category: "badge-earned",
      title: "Badge unlocked",
      body: "First Merge",
      dedupeKey: "badge:user_1:first-merge",
    });

    assert.equal(first.created, true);
    assert.equal(second.created, false);
    assert.equal(second.muted, false);
    assert.equal(second.notification, null);
    assert.equal(db.notifications.length, 1);
  });

  test("allows two different users to share an event-level dedupeKey while preventing duplicates for the same user", async () => {
    const db = makeMemoryDb();
    const eventKey = "announcement:ann_1";

    const user1First = await notifyUser(db.client, {
      userId: "user_1",
      category: "announcement",
      title: "Season kickoff",
      body: "Coding starts today.",
      dedupeKey: eventKey,
    });
    const user2First = await notifyUser(db.client, {
      userId: "user_2",
      category: "announcement",
      title: "Season kickoff",
      body: "Coding starts today.",
      dedupeKey: eventKey,
    });
    const user1Duplicate = await notifyUser(db.client, {
      userId: "user_1",
      category: "announcement",
      title: "Season kickoff",
      body: "Coding starts today.",
      dedupeKey: eventKey,
    });

    assert.equal(user1First.created, true);
    assert.equal(user2First.created, true);
    assert.equal(user1Duplicate.created, false);
    assert.equal(db.notifications.length, 2);
  });

  test("does not create an in-app notification for categories with supportsInApp=false", async () => {
    const db = makeMemoryDb();
    assert.equal(await isInAppNotificationEnabled("user_1", "weekly-digest", db.client), false);

    const result = await notifyUser(db.client, {
      userId: "user_1",
      category: "weekly-digest",
      title: "Your weekly digest",
      body: "Rank #4",
      dedupeKey: "digest:2026-11-30",
    });

    assert.equal(result.created, false);
    assert.equal(result.muted, false);
    assert.equal(result.notification, null);
    assert.equal(db.notifications.length, 0);
  });

  test("notifyDisputeUpdate formats status copy and deduplicates per dispute status", async () => {
    const db = makeMemoryDb();
    const first = await notifyDisputeUpdate(db.client, {
      userId: "user_1",
      disputeId: "disp_1",
      pullRequestId: "pr_9",
      prNumber: 9,
      repoFullName: "org/repo",
      status: "UPHELD",
      note: "Points restored.",
    });
    const duplicate = await notifyDisputeUpdate(db.client, {
      userId: "user_1",
      disputeId: "disp_1",
      pullRequestId: "pr_9",
      prNumber: 9,
      repoFullName: "org/repo",
      status: "UPHELD",
      note: "Points restored.",
    });

    assert.equal(first.created, true);
    assert.match(first.notification?.title ?? "", /Dispute upheld: org\/repo#9/);
    assert.match(first.notification?.body ?? "", /Points restored\./);
    assert.equal(duplicate.created, false);
    assert.equal(db.notifications.length, 1);
  });

  test("rejects unsafe non-relative notification href values", async () => {
    const db = makeMemoryDb();
    for (const badHref of [
      "javascript:alert(1)",
      "//evil.com/phish",
      "https://evil.com/phish",
      "dashboard",
      "/dashboard\r\nSet-Cookie: a=b",
    ]) {
      await assert.rejects(
        () =>
          notifyUser(db.client, {
            userId: "user_1",
            category: "announcement",
            title: "Test",
            body: "Test",
            href: badHref,
          }),
        /safe relative path/,
      );
    }

    const ok = await notifyUser(db.client, {
      userId: "user_1",
      category: "announcement",
      title: "Test",
      body: "Test",
      href: " /dashboard/prs?pr=1 ",
    });
    assert.equal(ok.created, true);
    assert.equal(ok.notification?.href, "/dashboard/prs?pr=1");
  });
});

describe("notification preferences", () => {
  test("missing preference rows default to enabled for supported channels", () => {
    const resolved = mergeNotificationPreferences([]);
    assert.equal(resolved.length, NOTIFICATION_CATEGORIES.length);

    const prScored = resolved.find((item) => item.key === "pr-scored");
    assert.equal(prScored?.inAppEnabled, true);
    assert.equal(prScored?.emailEnabled, true);

    const digest = resolved.find((item) => item.key === "weekly-digest");
    assert.equal(digest?.inAppEnabled, false);
    assert.equal(digest?.emailEnabled, true);
  });

  test("skips notification creation when user muted in-app alerts for that category", async () => {
    const db = makeMemoryDb();
    await updateNotificationPreferences(
      "user_1",
      [{ category: "pr-scored", inAppEnabled: false }],
      db.client,
    );

    const result = await notifyUser(db.client, {
      userId: "user_1",
      category: "pr-scored",
      title: "PR #10 scored",
      body: "You earned 10 points.",
    });

    assert.equal(result.created, false);
    assert.equal(result.muted, true);
    assert.equal(db.notifications.length, 0);

    // Other users remain unaffected
    const otherUser = await notifyUser(db.client, {
      userId: "user_2",
      category: "pr-scored",
      title: "PR #11 scored",
      body: "You earned 10 points.",
    });
    assert.equal(otherUser.created, true);
  });

  test("updating one channel preserves the other channel's existing setting", async () => {
    const db = makeMemoryDb();
    await updateNotificationPreferences(
      "user_1",
      [{ category: "project-status", emailEnabled: false }],
      db.client,
    );
    await updateNotificationPreferences(
      "user_1",
      [{ category: "project-status", inAppEnabled: false }],
      db.client,
    );

    const prefs = await getNotificationPreferences("user_1", db.client);
    const projectStatus = prefs.find((item) => item.key === "project-status");
    assert.equal(projectStatus?.inAppEnabled, false);
    assert.equal(projectStatus?.emailEnabled, false);
  });

  test("preference updates never enable unsupported channels such as weekly-digest inAppEnabled", async () => {
    const db = makeMemoryDb();
    const prefs = await updateNotificationPreferences(
      "user_1",
      [{ category: "weekly-digest", inAppEnabled: true, emailEnabled: false }],
      db.client,
    );

    const digest = prefs.find((item) => item.key === "weekly-digest");
    assert.equal(digest?.supportsInApp, false);
    assert.equal(digest?.inAppEnabled, false);
    assert.equal(digest?.emailEnabled, false);

    // Even if a stored row somehow had inAppEnabled=true, notifyUser still refuses to create one.
    db.preferences.set("user_1:weekly-digest", {
      id: "pref_forced",
      userId: "user_1",
      category: "weekly-digest",
      inAppEnabled: true,
      emailEnabled: true,
      updatedAt: new Date(),
    });
    const notifyResult = await notifyUser(db.client, {
      userId: "user_1",
      category: "weekly-digest",
      title: "Weekly digest",
      body: "Summary",
    });
    assert.equal(notifyResult.created, false);
    assert.equal(db.notifications.length, 0);
  });

  test("rejects unknown notification categories", async () => {
    const db = makeMemoryDb();
    await assert.rejects(
      () =>
        updateNotificationPreferences(
          "user_1",
          [{ category: "unknown-category" as never, inAppEnabled: false }],
          db.client,
        ),
      /Unknown notification category/,
    );
  });

  test("isEligibleNotificationRecipient requires a non-banned user", () => {
    assert.equal(isEligibleNotificationRecipient(null), false);
    assert.equal(isEligibleNotificationRecipient(undefined), false);
    assert.equal(isEligibleNotificationRecipient({ bannedAt: new Date("2026-12-01T00:00:00Z") }), false);
    assert.equal(isEligibleNotificationRecipient({ bannedAt: null }), true);
    assert.equal(isEligibleNotificationRecipient({}), true);
  });

  test("notifyUser and notifyDisputeUpdate enforce banned, missing, lookup-failure, and tx locking rules", async () => {
    const db = makeMemoryDb({ withTransaction: true, withRowLock: true });

    // 1. Explicit recipientBanned: true short-circuits immediately
    const bannedFlagResult = await notifyUser(db.client, {
      userId: "user_active",
      category: "pr-scored",
      title: "PR #1 scored",
      body: "Points added",
      recipientBanned: true,
    });
    assert.equal(bannedFlagResult.created, false);
    assert.equal(bannedFlagResult.muted, false);
    assert.equal(db.notifications.length, 0);
    assert.equal(db.stats().userLookupCount, 0);

    // 2. Explicit recipientBanned: false MUST NOT bypass fresh DB eligibility check
    const staleFalseBypassAttempt = await notifyUser(db.client, {
      userId: "user_banned",
      category: "pr-scored",
      title: "PR #1 scored",
      body: "Should be blocked despite stale false",
      recipientBanned: false,
    });
    assert.equal(staleFalseBypassAttempt.created, false);
    assert.equal(db.notifications.length, 0);
    assert.equal(db.stats().transactionCount, 1);
    assert.equal(db.stats().rowLockCount, 1);
    assert.equal(db.stats().userLookupCount, 1);

    // 3. notifyDisputeUpdate suppresses both explicit true and stale false on banned DB user
    const disputeBanned = await notifyDisputeUpdate(db.client, {
      userId: "user_banned",
      disputeId: "disp_banned",
      pullRequestId: "pr_1",
      prNumber: 1,
      repoFullName: "org/repo",
      status: "IN_REVIEW",
      recipientBanned: false,
    });
    assert.equal(disputeBanned.created, false);
    assert.equal(db.notifications.length, 0);

    // 4. Missing recipient user is treated as ineligible
    const missingUserResult = await notifyUser(db.client, {
      userId: "user_missing",
      category: "pr-scored",
      title: "PR #2 scored",
      body: "Missing user",
      recipientBanned: false,
    });
    assert.equal(missingUserResult.created, false);
    assert.equal(db.notifications.length, 0);

    // 5. Failed eligibility lookup fails closed
    const failingDb = makeMemoryDb({ failUserLookup: true });
    const failedLookupResult = await notifyUser(failingDb.client, {
      userId: "user_active",
      category: "pr-scored",
      title: "PR #3 scored",
      body: "Should fail closed",
      recipientBanned: false,
    });
    assert.equal(failedLookupResult.created, false);
    assert.equal(failingDb.notifications.length, 0);

    // 6. Unavailable user lookup fails closed (even when recipientBanned is false)
    const noUserClient = {
      notification: db.client.notification,
      notificationPreference: db.client.notificationPreference,
    } as unknown as NotificationDbClient;
    const unavailableLookupResult = await notifyUser(noUserClient, {
      userId: "user_active",
      category: "pr-scored",
      title: "PR #4 scored",
      body: "Should fail closed when lookup is unavailable",
      recipientBanned: false,
    });
    assert.equal(unavailableLookupResult.created, false);
    assert.equal(db.notifications.length, 0);

    // 7. Simulated race: user is banned right before/under the User FOR SHARE row lock in tx
    const raceDb = makeMemoryDb({
      withRowLock: true,
      onRowLock: (userId) => {
        // Concurrent ban commits before tx reads bannedAt under FOR SHARE lock
        raceDb.users.set(userId, { bannedAt: new Date("2026-12-01T00:05:00Z") });
      },
    });
    const raceBlocked = await notifyUser(raceDb.client, {
      userId: "user_active",
      category: "pr-scored",
      title: "PR #5 scored",
      body: "Blocked by locked tx re-check",
      recipientBanned: false,
    });
    assert.equal(raceBlocked.created, false);
    assert.equal(raceDb.notifications.length, 0);
    assert.equal(raceDb.stats().rowLockCount, 1);

    // 8. Eligible active user inside a Prisma transaction client succeeds
    const allowedLookup = await notifyUser(db.client, {
      userId: "user_active",
      category: "pr-scored",
      title: "PR #6 scored",
      body: "Allowed",
    });
    assert.equal(allowedLookup.created, true);
    assert.equal(db.notifications.length, 1);
  });

  test("registrationDecisionDedupeKey versions keys by previousReviewedAt and notifyUser uses skipDuplicates when available", async () => {
    const t1 = new Date("2026-12-01T10:00:00Z");
    const t2 = new Date("2026-12-01T11:00:00Z");
    assert.equal(registrationDecisionDedupeKey("reg_1", "APPROVED", null), "registration:reg_1:APPROVED:r0");
    assert.equal(
      registrationDecisionDedupeKey("reg_1", "REJECTED", t1),
      `registration:reg_1:REJECTED:r${t1.getTime()}`,
    );
    assert.notEqual(
      registrationDecisionDedupeKey("reg_1", "APPROVED", null),
      registrationDecisionDedupeKey("reg_1", "APPROVED", t2),
    );

    const rows: Notification[] = [];
    let createCalls = 0;
    const skipDupClient = {
      user: { async findUnique() { return { bannedAt: null }; } },
      notificationPreference: { async findUnique() { return null; } },
      notification: {
        async create() {
          createCalls += 1;
          throw new Error("Should not call throwing create() when createManyAndReturn exists");
        },
        async createManyAndReturn(args: {
          data: Array<{ userId: string; category: string; title: string; body: string; href: string | null; dedupeKey: string | null }>;
          skipDuplicates?: boolean;
        }) {
          assert.equal(args.skipDuplicates, true);
          const d = args.data[0]!;
          if (d.dedupeKey && rows.some((r) => r.userId === d.userId && r.dedupeKey === d.dedupeKey)) {
            return [];
          }
          const created: Notification = {
            id: `n_${rows.length + 1}`,
            userId: d.userId,
            category: d.category,
            title: d.title,
            body: d.body,
            href: d.href,
            dedupeKey: d.dedupeKey,
            readAt: null,
            createdAt: new Date(),
          };
          rows.push(created);
          return [created];
        },
      },
    } as unknown as NotificationDbClient;

    const first = await notifyUser(skipDupClient, {
      userId: "u_1",
      category: "pr-scored",
      title: "Scored",
      body: "Body",
      dedupeKey: "k1",
    });
    const dup = await notifyUser(skipDupClient, {
      userId: "u_1",
      category: "pr-scored",
      title: "Scored again",
      body: "Body",
      dedupeKey: "k1",
    });
    assert.equal(createCalls, 0);
    assert.equal(first.created, true);
    assert.equal(dup.created, false);
    assert.equal(rows.length, 1);

    // Lightweight mock without SQL methods/tx falls back cleanly to create()
    let lightweightCreateCalls = 0;
    const lightweightMock = {
      user: { async findUnique() { return { bannedAt: null }; } },
      notificationPreference: { async findUnique() { return null; } },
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
          lightweightCreateCalls += 1;
          return {
            id: "mock_1",
            userId: args.data.userId,
            category: args.data.category,
            title: args.data.title,
            body: args.data.body,
            href: args.data.href ?? null,
            dedupeKey: args.data.dedupeKey ?? null,
            readAt: null,
            createdAt: new Date(),
          };
        },
      },
    } as unknown as NotificationDbClient;
    const fallbackRes = await notifyUser(lightweightMock, {
      userId: "u_1",
      category: "pr-scored",
      title: "Mock fallback",
      body: "Body",
      dedupeKey: "k_fallback",
    });
    assert.equal(lightweightCreateCalls, 1);
    assert.equal(fallbackRes.created, true);

    // SQL/Prisma-shaped client lacking createManyAndReturn fails clearly instead of risking 25P02
    const brokenSqlClient = {
      user: { async findUnique() { return { bannedAt: null }; } },
      notificationPreference: { async findUnique() { return null; } },
      async $queryRaw() { return [{ "?column?": 1 }]; },
      notification: {
        async create() {
          throw new Error("Unsafe fallback should never execute on SQL clients");
        },
      },
    } as unknown as NotificationDbClient;
    await assert.rejects(
      notifyUser(brokenSqlClient, {
        userId: "u_1",
        category: "pr-scored",
        title: "Unsafe SQL client",
        body: "Should reject",
        dedupeKey: "k_unsafe",
      }),
      /must implement createManyAndReturn/,
    );
  });
});
