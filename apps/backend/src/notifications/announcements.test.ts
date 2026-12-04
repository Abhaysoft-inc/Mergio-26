import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Announcement, EmailOutbox, Notification } from "@repo/db";
import { publishDueAnnouncements, type AnnouncementPublishDb } from "@repo/db/announcements";

describe("backend announcement scheduler recovery (mocked unit tests)", () => {
  test("recovers due scheduled announcement across worker restart without duplicating on retry", async () => {
    const notifications: Notification[] = [];
    const emails: EmailOutbox[] = [];
    let seq = 0;

    const scheduled: Announcement = {
      id: "ann_sched_1",
      kind: "FEED",
      subject: "Coding phase ends soon",
      body: "Wrap up your PRs before the freeze!",
      audience: "CONTRIBUTORS",
      optedInOnly: false,
      status: "DRAFT",
      recipientCount: null,
      createdById: "org_1",
      sentById: null,
      sentAt: null,
      published: false,
      publishedAt: null,
      scheduledAt: new Date("2026-12-01T01:00:00Z"),
      pinned: true,
      sendEmail: true,
      notificationDispatchedAt: null,
      emailDispatchedAt: null,
      createdAt: new Date("2026-12-01T00:00:00Z"),
      updatedAt: new Date("2026-12-01T00:00:00Z"),
    };

    const db: AnnouncementPublishDb = {
      announcement: {
        async findMany() {
          if (!scheduled.published && scheduled.scheduledAt && scheduled.scheduledAt <= new Date("2026-12-01T01:05:00Z")) {
            return [{ id: scheduled.id, published: scheduled.published }];
          }
          if (scheduled.published && (!scheduled.notificationDispatchedAt || (scheduled.sendEmail && !scheduled.emailDispatchedAt))) {
            return [{ id: scheduled.id, published: scheduled.published }];
          }
          return [];
        },
        async updateMany(args) {
          if (
            args.where.published === false &&
            (args.where as { kind?: string }).kind === "FEED" &&
            !scheduled.published
          ) {
            scheduled.published = true;
            scheduled.publishedAt = args.data.publishedAt as Date;
            return { count: 1 };
          }
          return { count: 0 };
        },
        async findUnique() {
          return { ...scheduled };
        },
        async update(args) {
          if (args.data.notificationDispatchedAt instanceof Date) {
            scheduled.notificationDispatchedAt = args.data.notificationDispatchedAt;
          }
          if (args.data.emailDispatchedAt instanceof Date) {
            scheduled.emailDispatchedAt = args.data.emailDispatchedAt;
          }
          return { ...scheduled };
        },
      },
      user: {
        async findMany() {
          return [{ id: "u_contrib", email: "c@example.com", name: "Contrib" }];
        },
      },
      notificationPreference: {
        async findMany() {
          return [];
        },
      },
      notification: {
        async createMany(args) {
          let count = 0;
          for (const d of args.data) {
            if (notifications.some((n) => n.userId === d.userId && n.dedupeKey === d.dedupeKey)) {
              continue;
            }
            notifications.push({
              id: `n_${++seq}`,
              userId: d.userId,
              category: d.category,
              title: d.title,
              body: d.body,
              href: d.href ?? null,
              dedupeKey: d.dedupeKey ?? null,
              readAt: null,
              createdAt: new Date(),
            });
            count += 1;
          }
          return { count };
        },
      },
      emailOutbox: {
        async createManyAndReturn(args) {
          const inserted: Array<{ id: string }> = [];
          for (const d of args.data) {
            if (emails.some((e) => e.toUserId === d.toUserId && e.dedupeKey === d.dedupeKey)) {
              continue;
            }
            const id = `e_${++seq}`;
            emails.push({
              id,
              toEmail: d.toEmail,
              toUserId: d.toUserId ?? null,
              category: d.category,
              templateKey: d.templateKey ?? null,
              kind: d.kind ?? "BULK",
              unsubscribeUrl: d.unsubscribeUrl ?? null,
              announcementId: d.announcementId ?? null,
              invitationId: d.invitationId ?? null,
              subject: d.subject,
              text: d.text,
              html: d.html,
              dedupeKey: d.dedupeKey ?? null,
              status: "PENDING",
              attempts: 0,
              lastError: null,
              lockedAt: null,
              nextAttemptAt: new Date(),
              sentAt: null,
              createdAt: new Date(),
              updatedAt: new Date(),
            });
            inserted.push({ id });
          }
          return inserted;
        },
      },
      async $transaction(fn) {
        return fn(db);
      },
    };

    const run1 = await publishDueAnnouncements(db, new Date("2026-12-01T01:05:00Z"));
    assert.equal(run1.publishedCount, 1);
    assert.equal(run1.notificationCount, 1);
    assert.equal(run1.emailIds.length, 1);

    // Simulate worker restart & immediate re-poll
    const run2 = await publishDueAnnouncements(db, new Date("2026-12-01T01:05:05Z"));
    assert.equal(run2.checked, 0);
    assert.equal(notifications.length, 1);
    assert.equal(emails.length, 1);
  });
});
