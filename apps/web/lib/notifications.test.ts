import assert from "node:assert/strict";
import { describe, test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { EmailOutbox, Notification, NotificationPreference } from "@repo/db";
import {
  notifyAndQueueEmail,
  type NotificationAndEmailDbClient,
} from "@repo/db/notifications";
import {
  NOTIFICATIONS_UPDATED_EVENT,
  dispatchNotificationsUpdated,
  markAllNotificationsReadRequest,
  markNotificationReadRequest,
  markReadSchema,
  parsePreferencePatchBody,
  safeNotificationHref,
} from "./notifications";

(globalThis as { React?: typeof React }).React = React;
const { NotificationsClient } = await import("../app/notifications/notifications-client");
const { NotificationBell } = await import("../components/notifications/notification-bell");
const { NotificationDetailModal } = await import(
  "../components/notifications/notification-detail-modal"
);
import {
  listUserNotifications,
  markNotificationsRead,
  type NotificationsDb,
} from "./notifications-service";

function makeInMemoryNotificationsDb(seed: Notification[]) {
  const rows = seed.map((row) => ({ ...row }));

  const db = {
    notification: {
      async findMany(args: {
        where: { userId: string; readAt?: null };
        take: number;
        cursor?: { id: string };
        skip?: number;
      }) {
        let filtered = rows
          .filter((row) => row.userId === args.where.userId)
          .filter((row) => (args.where.readAt === null ? row.readAt === null : true))
          .sort((a, b) => {
            const timeDiff = b.createdAt.getTime() - a.createdAt.getTime();
            return timeDiff !== 0 ? timeDiff : b.id.localeCompare(a.id);
          });

        if (args.cursor) {
          const idx = filtered.findIndex((row) => row.id === args.cursor!.id);
          filtered = idx >= 0 ? filtered.slice(idx + (args.skip ?? 0)) : [];
        }
        return filtered.slice(0, args.take);
      },
      async count(args: { where: { userId: string; readAt?: null } }) {
        return rows
          .filter((row) => row.userId === args.where.userId)
          .filter((row) => (args.where.readAt === null ? row.readAt === null : true))
          .length;
      },
      async updateMany(args: {
        where: { userId: string; readAt?: null; id?: { in: string[] } };
        data: { readAt: Date };
      }) {
        let count = 0;
        for (const row of rows) {
          if (row.userId !== args.where.userId) continue;
          if (args.where.readAt === null && row.readAt !== null) continue;
          if (args.where.id && !args.where.id.in.includes(row.id)) continue;
          row.readAt = args.data.readAt;
          count += 1;
        }
        return { count };
      },
    },
  };

  return { rows, db: db as unknown as NotificationsDb };
}

const seedRows: Notification[] = [
  {
    id: "n_1",
    userId: "user_a",
    category: "pr-scored",
    title: "PR #1 scored",
    body: "+15 points",
    href: "/dashboard/prs",
    dedupeKey: null,
    readAt: null,
    createdAt: new Date("2026-11-20T10:00:00Z"),
  },
  {
    id: "n_2",
    userId: "user_a",
    category: "badge-earned",
    title: "Badge earned",
    body: "First Merge",
    href: "/dashboard",
    dedupeKey: null,
    readAt: new Date("2026-11-20T11:00:00Z"),
    createdAt: new Date("2026-11-20T10:05:00Z"),
  },
  {
    id: "n_3",
    userId: "user_b",
    category: "project-status",
    title: "Project approved",
    body: "Secret project details",
    href: "/projects/secret/manage",
    dedupeKey: null,
    readAt: null,
    createdAt: new Date("2026-11-20T10:10:00Z"),
  },
];

describe("authorization-sensitive notification scoping", () => {
  test("listUserNotifications returns only the signed-in user's notifications and unread count", async () => {
    const { db } = makeInMemoryNotificationsDb(seedRows);

    const resA = await listUserNotifications("user_a", { limit: 10 }, db);
    assert.deepEqual(
      resA.notifications.map((item) => item.id),
      ["n_2", "n_1"],
    );
    assert.equal(resA.unreadCount, 1);

    const resUnreadA = await listUserNotifications("user_a", { unreadOnly: true, limit: 10 }, db);
    assert.deepEqual(
      resUnreadA.notifications.map((item) => item.id),
      ["n_1"],
    );
  });

  test("markNotificationsRead cannot mark another user's notifications as read", async () => {
    const { rows, db } = makeInMemoryNotificationsDb(seedRows);

    const crossUserAttempt = await markNotificationsRead("user_a", { ids: ["n_3"] }, db);
    assert.equal(crossUserAttempt.updatedCount, 0);
    assert.equal(crossUserAttempt.unreadCount, 1);
    assert.equal(rows.find((row) => row.id === "n_3")?.readAt, null);

    const markAllA = await markNotificationsRead("user_a", { all: true }, db);
    assert.equal(markAllA.updatedCount, 1);
    assert.equal(markAllA.unreadCount, 0);
    assert.equal(rows.find((row) => row.id === "n_3")?.readAt, null);
  });
});

describe("request payload validation", () => {
  test("markReadSchema validates ids vs all", () => {
    assert.equal(markReadSchema.safeParse({ all: true }).success, true);
    assert.equal(markReadSchema.safeParse({ ids: ["n_1"] }).success, true);
    assert.equal(markReadSchema.safeParse({ ids: [] }).success, false);
    assert.equal(markReadSchema.safeParse({ all: false }).success, false);
    assert.equal(markReadSchema.safeParse({}).success, false);
  });

  test("parsePreferencePatchBody accepts valid updates and rejects unknown categories or empty changes", () => {
    const single = parsePreferencePatchBody({ category: "pr-scored", inAppEnabled: false });
    assert.equal(single.ok, true);

    const batch = parsePreferencePatchBody({
      preferences: [
        { category: "pr-scored", emailEnabled: false },
        { category: "weekly-digest", emailEnabled: false },
      ],
    });
    assert.equal(batch.ok, true);

    const badCategory = parsePreferencePatchBody({ category: "not-a-category", inAppEnabled: false });
    assert.equal(badCategory.ok, false);

    const missingChannel = parsePreferencePatchBody({ category: "pr-scored" });
    assert.equal(missingChannel.ok, false);

    const unsupportedEnable = parsePreferencePatchBody({
      category: "weekly-digest",
      inAppEnabled: true,
    });
    assert.equal(unsupportedEnable.ok, false);

    const validDigestMute = parsePreferencePatchBody({
      category: "weekly-digest",
      emailEnabled: false,
    });
    assert.equal(validDigestMute.ok, true);

    const validDigestDisableBoth = parsePreferencePatchBody({
      category: "weekly-digest",
      inAppEnabled: false,
      emailEnabled: false,
    });
    assert.equal(validDigestDisableBoth.ok, true);
  });
});

describe("transactional notification caller eligibility enforcement", () => {
  function makeTxNotificationDb(options?: { onRowLock?: (userId: string) => void; failLookup?: boolean }) {
    const notifications: Notification[] = [];
    const emails: EmailOutbox[] = [];
    const preferences = new Map<string, NotificationPreference>();
    const users = new Map<string, { bannedAt: Date | null }>([
      ["owner_active", { bannedAt: null }],
      ["owner_banned", { bannedAt: new Date("2026-12-01T00:00:00Z") }],
    ]);
    let seq = 0;

    const tx = {
      user: {
        async findUnique(args: { where: { id: string } }) {
          if (options?.failLookup) throw new Error("Simulated lookup error");
          return users.get(args.where.id) ?? null;
        },
      },
      async $queryRaw(_strings: TemplateStringsArray, ...values: unknown[]) {
        options?.onRowLock?.(String(values[0] ?? ""));
        return [{ "?column?": 1 }];
      },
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
      emailOutbox: {
        async create(args: {
          data: {
            toEmail: string;
            toUserId: string | null;
            category: string;
            templateKey?: string | null;
            kind?: "TRANSACTIONAL" | "BULK";
            unsubscribeUrl?: string | null;
            announcementId?: string | null;
            invitationId?: string | null;
            subject: string;
            text: string;
            html: string;
            dedupeKey?: string | null;
          };
        }) {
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
            kind?: "TRANSACTIONAL" | "BULK";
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

    return {
      notifications,
      emails,
      users,
      tx: tx as unknown as NotificationAndEmailDbClient,
    };
  }

  test("suppresses project-status, project-repo, and registration-status flows when recipient is banned or banned mid-transaction", async () => {
    const store = makeTxNotificationDb();

    // Even when pre-tx caller read passes recipientBanned: false, banned DB owner is suppressed inside tx
    const projectStatusBanned = await notifyAndQueueEmail(store.tx, {
      userId: "owner_banned",
      category: "project-status",
      title: "Project approved",
      body: "Your project is live",
      href: "/projects/mergio/manage",
      dedupeKey: "project-status:rev_1",
      recipientBanned: false,
      email: {
        toEmail: "banned@example.com",
        subject: "Project approved",
        text: "Approved",
        html: "<p>Approved</p>",
      },
    });
    assert.equal(projectStatusBanned.inApp.created, false);
    assert.equal(projectStatusBanned.emailId, null);

    const repoDecisionBanned = await notifyAndQueueEmail(store.tx, {
      userId: "owner_banned",
      category: "project-status",
      title: "Repo accepted",
      body: "Repo accepted",
      href: "/projects/mergio/manage",
      dedupeKey: "project-repo:rev_2",
      recipientBanned: true,
      email: {
        toEmail: "banned@example.com",
        subject: "Repo accepted",
        text: "Accepted",
        html: "<p>Accepted</p>",
      },
    });
    assert.equal(repoDecisionBanned.inApp.created, false);
    assert.equal(repoDecisionBanned.emailId, null);

    // Concurrent ban between pre-tx read (recipientBanned: false) and FOR SHARE lock in registration-status tx
    const raceStore = makeTxNotificationDb({
      onRowLock: (userId) => {
        raceStore.users.set(userId, { bannedAt: new Date("2026-12-01T00:05:00Z") });
      },
    });
    const registrationRace = await notifyAndQueueEmail(raceStore.tx, {
      userId: "owner_active",
      category: "registration-status",
      title: "You're approved as a Mergio mentor",
      body: "Approved",
      href: "/dashboard",
      dedupeKey: "registration:reg_1:APPROVED",
      recipientBanned: false,
      email: {
        toEmail: "active@example.com",
        subject: "Approved",
        text: "Approved",
        html: "<p>Approved</p>",
      },
    });
    assert.equal(registrationRace.inApp.created, false);
    assert.equal(registrationRace.emailId, null);
    assert.equal(raceStore.notifications.length, 0);
    assert.equal(raceStore.emails.length, 0);

    // Eligible active user succeeds cleanly
    const activeSuccess = await notifyAndQueueEmail(store.tx, {
      userId: "owner_active",
      category: "registration-status",
      title: "You're approved as a Mergio mentor",
      body: "Approved",
      href: "/dashboard",
      dedupeKey: "registration:reg_2:APPROVED",
      recipientBanned: false,
      email: {
        toEmail: "active@example.com",
        subject: "Approved",
        text: "Approved",
        html: "<p>Approved</p>",
      },
    });
    assert.equal(activeSuccess.inApp.created, true);
    assert.ok(activeSuccess.emailId);
    assert.equal(store.notifications.length, 1);
    assert.equal(store.emails.length, 1);
  });
});

describe("notification detail modal, click targets, and read synchronization", () => {
  test("safeNotificationHref allows only single-leading-slash relative paths", () => {
    assert.equal(safeNotificationHref("/dashboard/prs?pr=1"), "/dashboard/prs?pr=1");
    assert.equal(safeNotificationHref(" /notifications "), "/notifications");
    assert.equal(safeNotificationHref(null), null);
    assert.equal(safeNotificationHref(""), null);
    assert.equal(safeNotificationHref("https://evil.example"), null);
    assert.equal(safeNotificationHref("//evil.example"), null);
    assert.equal(safeNotificationHref("javascript:alert(1)"), null);
    assert.equal(safeNotificationHref("/ok\nHeader: bad"), null);
  });

  test("NotificationDetailModal displays complete details, valid href action, null/unsafe omission, errors, and closes", () => {
    assert.equal(
      renderToStaticMarkup(
        createElement(NotificationDetailModal, { notification: null, onClose: () => {} }),
      ),
      "",
    );

    const longBody = "Full untruncated message body ".repeat(12).trim();
    const withHrefHtml = renderToStaticMarkup(
      createElement(NotificationDetailModal, {
        notification: {
          id: "n_modal_1",
          category: "pr-scored",
          title: "PR #42 scored (+20 pts)",
          body: longBody,
          href: "/dashboard",
          readAt: null,
          createdAt: "2026-12-01T10:00:00.000Z",
        },
        markingRead: false,
        error: "Couldn't mark notification as read.",
        onClose: () => {},
      }),
    );

    assert.match(withHrefHtml, /role="dialog"/);
    assert.match(withHrefHtml, /aria-modal="true"/);
    assert.match(withHrefHtml, /Pull request scored/);
    assert.match(withHrefHtml, /Unread/);
    assert.match(withHrefHtml, /PR #42 scored \(\+20 pts\)/);
    assert.ok(withHrefHtml.includes(longBody));
    assert.match(withHrefHtml, /href="\/dashboard"[^>]*>Open related page<\/a>/);
    assert.match(withHrefHtml, />Close<\/button>/);
    assert.match(withHrefHtml, /Couldn&#x27;t mark notification as read\./);

    const nullHrefHtml = renderToStaticMarkup(
      createElement(NotificationDetailModal, {
        notification: {
          id: "n_modal_2",
          category: "announcement",
          title: "Maintenance",
          body: "No link attached",
          href: null,
          readAt: "2026-12-01T11:00:00.000Z",
          createdAt: "2026-12-01T09:00:00.000Z",
        },
        onClose: () => {},
      }),
    );
    assert.match(nullHrefHtml, />Read</);
    assert.doesNotMatch(nullHrefHtml, /Open related page/);

    const unsafeHrefHtml = renderToStaticMarkup(
      createElement(NotificationDetailModal, {
        notification: {
          id: "n_modal_3",
          category: "announcement",
          title: "Blocked link",
          body: "Unsafe link rejected",
          href: "javascript:alert(1)",
          readAt: null,
          createdAt: "2026-12-01T09:00:00.000Z",
        },
        onClose: () => {},
      }),
    );
    assert.doesNotMatch(unsafeHrefHtml, /Open related page/);
    assert.doesNotMatch(unsafeHrefHtml, /javascript:/);
  });

  test("markNotificationReadRequest, markAllNotificationsReadRequest, and event sync handle success and failure", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const okRes = await markNotificationReadRequest(["n_1"], async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify({ updatedCount: 1, unreadCount: 2 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    assert.deepEqual(okRes, { updatedCount: 1, unreadCount: 2 });
    assert.equal(calls[0]?.url, "/api/v1/notifications/read");
    assert.equal(calls[0]?.init?.method, "PATCH");
    assert.equal(calls[0]?.init?.keepalive, true);
    assert.equal(calls[0]?.init?.body, JSON.stringify({ ids: ["n_1"] }));

    const allRes = await markAllNotificationsReadRequest(async (input, init) => {
      calls.push({ url: String(input), init });
      return new Response(JSON.stringify({ updatedCount: 2, unreadCount: 0 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    });
    assert.deepEqual(allRes, { updatedCount: 2, unreadCount: 0 });
    assert.equal(calls[1]?.init?.body, JSON.stringify({ all: true }));

    await assert.rejects(
      markNotificationReadRequest(["n_2"], async () => new Response("Unauthorized", { status: 401 })),
      /Couldn't mark notification as read/,
    );

    const events: unknown[] = [];
    const origWindow = (globalThis as { window?: unknown }).window;
    const target = new EventTarget();
    (globalThis as { window?: unknown }).window = target;
    const listener = (ev: Event) => events.push((ev as CustomEvent).detail);
    target.addEventListener(NOTIFICATIONS_UPDATED_EVENT, listener);
    try {
      dispatchNotificationsUpdated({ unreadCount: 1, markedId: "n_1" });
      assert.deepEqual(events, [{ unreadCount: 1, markedId: "n_1" }]);
    } finally {
      target.removeEventListener(NOTIFICATIONS_UPDATED_EVENT, listener);
      if (origWindow === undefined) delete (globalThis as { window?: unknown }).window;
      else (globalThis as { window?: unknown }).window = origWindow;
    }
  });

  test("NotificationsClient renders non-nested button rows and sibling Mark read buttons without stretched anchors", () => {
    const html = renderToStaticMarkup(
      createElement(NotificationsClient, {
        initialUnreadCount: 2,
        initialNextCursor: null,
        initialPreferences: [],
        initialNotifications: [
          {
            id: "n_with_href",
            category: "pr-scored",
            title: "PR #5 scored",
            body: "Earned 10 pts",
            href: "/dashboard",
            readAt: null,
            createdAt: "2026-12-01T10:00:00.000Z",
          },
          {
            id: "n_unread_null_href",
            category: "announcement",
            title: "Maintenance window",
            body: "Brief downtime tonight",
            href: null,
            readAt: null,
            createdAt: "2026-12-01T09:00:00.000Z",
          },
          {
            id: "n_read_unsafe_href",
            category: "announcement",
            title: "Legacy alert",
            body: "Already read",
            href: "https://evil.example",
            readAt: "2026-12-01T08:00:00.000Z",
            createdAt: "2026-12-01T08:00:00.000Z",
          },
        ],
      }),
    );

    assert.doesNotMatch(html, /after:absolute/);
    assert.match(html, /<button type="button"[^>]*>.*?PR #5 scored.*?<\/button><button type="button"[^>]*>Mark read<\/button>/);
    assert.match(html, /<button type="button"[^>]*>.*?Maintenance window.*?<\/button><button type="button"[^>]*>Mark read<\/button>/);
    assert.match(html, /<button type="button"[^>]*>.*?Legacy alert.*?<\/button>/);
    assert.doesNotMatch(html, /https:\/\/evil\.example/);

    const bellHtml = renderToStaticMarkup(
      createElement(NotificationBell, { initialUnreadCount: 2 }),
    );
    assert.match(bellHtml, /aria-label="Notifications \(2 unread\)"/);
  });
});
