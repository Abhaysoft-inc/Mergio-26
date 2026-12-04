import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { EmailKind, EmailOutbox, Notification, NotificationPreference } from "./index";
import { escapeHtml, queueEmail } from "./email";
import {
  isEmailNotificationEnabled,
  notifyAndQueueEmail,
  notifyDisputeUpdate,
  type NotificationAndEmailDbClient,
} from "./notifications";

function makeMemoryOutbox(options?: {
  withTransaction?: boolean;
  withRowLock?: boolean;
  failUserLookup?: boolean;
  onRowLock?: (userId: string) => void;
}) {
  const rows: EmailOutbox[] = [];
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

  const txDb = {
    user: {
      async findUnique(args: { where: { id: string } }) {
        userLookupCount += 1;
        if (options?.failUserLookup) {
          throw new Error("Simulated DB error checking recipient");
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
            (r) => r.userId === args.data.userId && r.dedupeKey === args.data.dedupeKey,
          )
        ) {
          throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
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
      async findMany(args: { where: { userId: string } }) {
        return [...preferences.values()].filter((r) => r.userId === args.where.userId);
      },
      async findUnique(args: { where: { userId_category: { userId: string; category: string } } }) {
        return (
          preferences.get(
            `${args.where.userId_category.userId}:${args.where.userId_category.category}`,
          ) ?? null
        );
      },
      async upsert(args: {
        where: { userId_category: { userId: string; category: string } };
        create: { userId: string; category: string; inAppEnabled: boolean; emailEnabled: boolean };
        update: { inAppEnabled: boolean; emailEnabled: boolean };
      }) {
        const key = `${args.where.userId_category.userId}:${args.where.userId_category.category}`;
        const prev = preferences.get(key);
        const row: NotificationPreference = prev
          ? { ...prev, ...args.update, updatedAt: new Date() }
          : { id: `pref_${++seq}`, ...args.create, updatedAt: new Date() };
        preferences.set(key, row);
        return row;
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
          rows.some(
            (r) => r.toUserId === args.data.toUserId && r.dedupeKey === args.data.dedupeKey,
          )
        ) {
          throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
        }
        const created = new Date("2026-11-30T09:00:00Z");
        const row: EmailOutbox = {
          id: `email_${++seq}`,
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
          nextAttemptAt: created,
          sentAt: null,
          createdAt: created,
          updatedAt: created,
        };
        rows.push(row);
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
            rows.some((r) => r.toUserId === d.toUserId && r.dedupeKey === d.dedupeKey)
          ) {
            continue;
          }
          created.push(await this.create({ data: d }));
        }
        return created;
      },
    },
  };

  const db = options?.withTransaction
    ? {
        ...txDb,
        async $transaction<T>(fn: (tx: typeof txDb) => Promise<T>): Promise<T> {
          return fn(txDb);
        },
      }
    : txDb;

  return {
    rows,
    notifications,
    preferences,
    users,
    stats: () => ({ userLookupCount, rowLockCount }),
    db: db as unknown as NotificationAndEmailDbClient & {
      emailOutbox: typeof txDb.emailOutbox;
      user: typeof txDb.user;
    },
  };
}

describe("email preferences, deduplication, escaping, and dispute helper", () => {
  test("escapeHtml neutralizes HTML special characters", () => {
    assert.equal(escapeHtml(`<b>"Tom & Jerry's"</b>`), "&lt;b&gt;&quot;Tom &amp; Jerry&#39;s&quot;&lt;/b&gt;");
  });
  test("respects email preferences and blocks unsupported email categories", async () => {
    const mem = makeMemoryOutbox();
    assert.equal(await isEmailNotificationEnabled("user_1", "pr-scored", mem.db), true);

    mem.preferences.set("user_1:pr-scored", {
      id: "pref_1",
      userId: "user_1",
      category: "pr-scored",
      inAppEnabled: true,
      emailEnabled: false,
      updatedAt: new Date(),
    });

    const mutedResult = await notifyAndQueueEmail(mem.db, {
      userId: "user_1",
      category: "pr-scored",
      title: "PR scored",
      body: "+15 points",
      dedupeKey: "pr-scored:pr_1",
      email: {
        toEmail: "dev@example.com",
        subject: "PR scored",
        text: "Hello",
        html: "<p>Hello</p>",
      },
    });

    assert.equal(mutedResult.inApp.created, true);
    assert.equal(mutedResult.emailMuted, true);
    assert.equal(mutedResult.emailId, null);
    assert.equal(mem.rows.length, 0);

    assert.equal(
      await isEmailNotificationEnabled("user_1", "unknown-category" as never, mem.db),
      false,
    );
  });

  test("deduplicates queued emails per (userId, dedupeKey) while allowing distinct users", async () => {
    const mem = makeMemoryOutbox();
    const first = await notifyAndQueueEmail(mem.db, {
      userId: "user_1",
      category: "badge-earned",
      title: "Badge unlocked",
      body: "First Merge",
      dedupeKey: "badge:s1:first-merge",
      email: {
        toEmail: "u1@example.com",
        subject: "Badge unlocked",
        text: "Congrats",
        html: "<p>Congrats</p>",
      },
    });
    const duplicateSameUser = await notifyAndQueueEmail(mem.db, {
      userId: "user_1",
      category: "badge-earned",
      title: "Badge unlocked",
      body: "First Merge",
      dedupeKey: "badge:s1:first-merge",
      email: {
        toEmail: "u1@example.com",
        subject: "Badge unlocked",
        text: "Congrats",
        html: "<p>Congrats</p>",
      },
    });
    const secondUser = await notifyAndQueueEmail(mem.db, {
      userId: "user_2",
      category: "badge-earned",
      title: "Badge unlocked",
      body: "First Merge",
      dedupeKey: "badge:s1:first-merge",
      email: {
        toEmail: "u2@example.com",
        subject: "Badge unlocked",
        text: "Congrats",
        html: "<p>Congrats</p>",
      },
    });

    assert.ok(first.emailId);
    assert.equal(duplicateSameUser.emailId, null);
    assert.ok(secondUser.emailId);
    assert.equal(mem.rows.length, 2);
  });

  test("notifyDisputeUpdate queues email and in-app notification when recipient is provided", async () => {
    const mem = makeMemoryOutbox();
    const res = await notifyDisputeUpdate(mem.db, {
      userId: "user_1",
      disputeId: "disp_7",
      pullRequestId: "pr_7",
      prNumber: 7,
      repoFullName: "org/repo",
      status: "REJECTED",
      note: "Insufficient evidence",
      recipient: { email: "dev@example.com", name: "Aryav" },
    });

    assert.equal(res.created, true);
    assert.ok(res.emailId);
    assert.equal(mem.rows[0]?.category, "dispute-update");
    assert.equal(mem.rows[0]?.dedupeKey, "dispute:disp_7:REJECTED");
    assert.match(mem.rows[0]?.text ?? "", /Insufficient evidence/);
  });

  test("notifyAndQueueEmail and notifyDisputeUpdate block banned, stale-false, missing, lookup-failure, and mid-tx banned recipients", async () => {
    const mem = makeMemoryOutbox({ withTransaction: true, withRowLock: true });

    // 1. Explicit recipientBanned: true short-circuits immediately
    const blockedDirect = await notifyAndQueueEmail(mem.db, {
      userId: "user_active",
      category: "project-status",
      title: "Project approved",
      body: "Approved",
      dedupeKey: "proj:banned",
      recipientBanned: true,
      email: {
        toEmail: "active@example.com",
        subject: "Project approved",
        text: "Approved",
        html: "<p>Approved</p>",
      },
    });
    assert.equal(blockedDirect.inApp.created, false);
    assert.equal(blockedDirect.emailId, null);
    assert.equal(blockedDirect.emailMuted, false);
    assert.equal(mem.stats().userLookupCount, 0);

    // 2. Explicit recipientBanned: false STILL performs locked DB check and blocks banned DB user
    const blockedStaleFalse = await notifyAndQueueEmail(mem.db, {
      userId: "user_banned",
      category: "project-status",
      title: "Project approved",
      body: "Approved",
      dedupeKey: "proj:stale-false",
      recipientBanned: false,
      email: {
        toEmail: "banned@example.com",
        subject: "Project approved",
        text: "Approved",
        html: "<p>Approved</p>",
      },
    });
    assert.equal(blockedStaleFalse.inApp.created, false);
    assert.equal(blockedStaleFalse.emailId, null);
    assert.equal(mem.stats().rowLockCount, 1);
    assert.equal(mem.stats().userLookupCount, 1);

    // 3. notifyDisputeUpdate suppresses when recipient.bannedAt is set OR DB user is banned even if bannedAt: null was passed
    const blockedDispute = await notifyDisputeUpdate(mem.db, {
      userId: "user_banned",
      disputeId: "disp_8",
      pullRequestId: "pr_8",
      prNumber: 8,
      repoFullName: "org/repo",
      status: "UPHELD",
      recipient: {
        email: "banned@example.com",
        name: "Banned User",
        bannedAt: null,
      },
    });
    assert.equal(blockedDispute.created, false);
    assert.equal(blockedDispute.emailId, null);
    assert.equal(mem.notifications.length, 0);
    assert.equal(mem.rows.length, 0);

    // 4. Banning user between pre-tx read and locked tx write suppresses both notification & email
    const raceMem = makeMemoryOutbox({
      withRowLock: true,
      onRowLock: (userId) => {
        raceMem.users.set(userId, { bannedAt: new Date("2026-12-01T00:05:00Z") });
      },
    });
    const raceResult = await notifyAndQueueEmail(raceMem.db, {
      userId: "user_active",
      category: "registration-status",
      title: "Approved",
      body: "Approved",
      dedupeKey: "reg:race",
      recipientBanned: false,
      email: {
        toEmail: "active@example.com",
        subject: "Approved",
        text: "Approved",
        html: "<p>Approved</p>",
      },
    });
    assert.equal(raceResult.inApp.created, false);
    assert.equal(raceResult.emailId, null);
    assert.equal(raceMem.notifications.length, 0);
    assert.equal(raceMem.rows.length, 0);
    assert.equal(raceMem.stats().userLookupCount, 1);

    // 5. Missing user & failing eligibility lookup fail closed
    const missingResult = await notifyAndQueueEmail(mem.db, {
      userId: "user_missing",
      category: "project-status",
      title: "Approved",
      body: "Approved",
      dedupeKey: "proj:missing",
      recipientBanned: false,
      email: {
        toEmail: "missing@example.com",
        subject: "Approved",
        text: "Approved",
        html: "<p>Approved</p>",
      },
    });
    assert.equal(missingResult.inApp.created, false);
    assert.equal(missingResult.emailId, null);

    const failingMem = makeMemoryOutbox({ failUserLookup: true });
    const failingResult = await notifyAndQueueEmail(failingMem.db, {
      userId: "user_active",
      category: "project-status",
      title: "Approved",
      body: "Approved",
      dedupeKey: "proj:fail",
      recipientBanned: false,
      email: {
        toEmail: "active@example.com",
        subject: "Approved",
        text: "Approved",
        html: "<p>Approved</p>",
      },
    });
    assert.equal(failingResult.inApp.created, false);
    assert.equal(failingResult.emailId, null);

    // 6. Active user executes a single eligibility lookup inside notifyAndQueueEmail and queues both
    const checkCountsBefore = mem.stats().userLookupCount;
    const allowedDirect = await notifyAndQueueEmail(mem.db, {
      userId: "user_active",
      category: "project-status",
      title: "Project approved",
      body: "Approved",
      dedupeKey: "proj:active",
      recipientBanned: false,
      email: {
        toEmail: "active@example.com",
        subject: "Project approved",
        text: "Approved",
        html: "<p>Approved</p>",
      },
    });
    assert.equal(allowedDirect.inApp.created, true);
    assert.ok(allowedDirect.emailId);
    assert.equal(mem.stats().userLookupCount - checkCountsBefore, 1);
    assert.equal(mem.notifications.length, 1);
    assert.equal(mem.rows.length, 1);
  });

  test("queueEmail uses skipDuplicates via createManyAndReturn when available so duplicates never raise P2002", async () => {
    const queued: EmailOutbox[] = [];
    let createCalls = 0;
    const tx = {
      emailOutbox: {
        async create() {
          createCalls += 1;
          throw new Error("Should not call throwing create() when createManyAndReturn exists");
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
            dedupeKey: string | null;
          }>;
          skipDuplicates?: boolean;
        }) {
          assert.equal(args.skipDuplicates, true);
          const d = args.data[0]!;
          if (
            d.dedupeKey &&
            d.toUserId &&
            queued.some((r) => r.toUserId === d.toUserId && r.dedupeKey === d.dedupeKey)
          ) {
            return [];
          }
          const id = `e_${queued.length + 1}`;
          queued.push({
            id,
            toEmail: d.toEmail,
            toUserId: d.toUserId,
            category: d.category,
            templateKey: d.templateKey ?? null,
            kind: d.kind ?? "TRANSACTIONAL",
            unsubscribeUrl: d.unsubscribeUrl ?? null,
            announcementId: d.announcementId ?? null,
            invitationId: d.invitationId ?? null,
            subject: d.subject,
            text: d.text,
            html: d.html,
            dedupeKey: d.dedupeKey,
            status: "PENDING",
            attempts: 0,
            lastError: null,
            lockedAt: null,
            nextAttemptAt: new Date(),
            sentAt: null,
            createdAt: new Date(),
            updatedAt: new Date(),
          });
          return [{ id }];
        },
      },
    } as unknown as Parameters<typeof queueEmail>[0];

    const firstId = await queueEmail(tx, {
      toEmail: "u@example.com",
      toUserId: "u_1",
      category: "pr-scored",
      subject: "PR #1",
      text: "hi",
      html: "<p>hi</p>",
      dedupeKey: "pr-scored:1:ev0",
    });
    const dupId = await queueEmail(tx, {
      toEmail: "u@example.com",
      toUserId: "u_1",
      category: "pr-scored",
      subject: "PR #1 dup",
      text: "hi",
      html: "<p>hi</p>",
      dedupeKey: "pr-scored:1:ev0",
    });

    assert.equal(createCalls, 0);
    assert.ok(firstId);
    assert.equal(dupId, null);
    assert.equal(queued.length, 1);

    // Lightweight mock without SQL methods falls back cleanly to create()
    let lightweightCreateCalls = 0;
    const lightweightTx = {
      emailOutbox: {
        async create() {
          lightweightCreateCalls += 1;
          return { id: "mock_email_1" };
        },
      },
    } as unknown as Parameters<typeof queueEmail>[0];
    const fallbackEmailId = await queueEmail(lightweightTx, {
      toEmail: "u@example.com",
      toUserId: "u_1",
      category: "pr-scored",
      subject: "Mock fallback",
      text: "hi",
      html: "<p>hi</p>",
      dedupeKey: "email_fallback",
    });
    assert.equal(lightweightCreateCalls, 1);
    assert.equal(fallbackEmailId, "mock_email_1");

    // SQL/Prisma-shaped tx lacking createManyAndReturn fails clearly instead of risking 25P02
    const brokenSqlTx = {
      async $executeRaw() { return 0; },
      emailOutbox: {
        async create() {
          throw new Error("Unsafe fallback should never execute on SQL tx");
        },
      },
    } as unknown as Parameters<typeof queueEmail>[0];
    await assert.rejects(
      queueEmail(brokenSqlTx, {
        toEmail: "u@example.com",
        toUserId: "u_1",
        category: "pr-scored",
        subject: "Unsafe SQL tx",
        text: "hi",
        html: "<p>hi</p>",
        dedupeKey: "email_unsafe",
      }),
      /must implement createManyAndReturn/,
    );
  });
});
