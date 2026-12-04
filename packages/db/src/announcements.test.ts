import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type {
  Announcement,
  AnnouncementAudience,
  EmailOutbox,
  Notification,
  NotificationPreference,
  Prisma,
} from "./index";
import {
  announcementDedupeKey,
  publishAnnouncement,
  publishDueAnnouncements,
  userWhereForAnnouncementAudience,
  visibleAudiencesForRoles,
  type AnnouncementPublishDb,
} from "./announcements";

type MemoryUser = {
  id: string;
  email: string;
  name: string;
  bannedAt: Date | null;
  registrations: Array<{ role: "CONTRIBUTOR" | "MENTOR" | "MAINTAINER"; status: "PENDING" | "APPROVED" | "REJECTED" }>;
};

function matchesUserWhere(user: MemoryUser, where: Prisma.UserWhereInput): boolean {
  if ("bannedAt" in where && where.bannedAt === null && user.bannedAt !== null) return false;
  const regSome = where.registrations?.some;
  if (regSome) {
    return user.registrations.some((r) => {
      if (regSome.role !== undefined && r.role !== regSome.role) return false;
      if (regSome.status === undefined) return true;
      if (typeof regSome.status === "string") return r.status === regSome.status;
      if (typeof regSome.status === "object" && regSome.status !== null && "not" in regSome.status) {
        return r.status !== regSome.status.not;
      }
      return true;
    });
  }
  return true;
}

function makeMockAnnouncementDb(seed: {
  users: MemoryUser[];
  announcements?: Announcement[];
  preferences?: NotificationPreference[];
  notifications?: Notification[];
  emails?: EmailOutbox[];
}) {
  const users = seed.users;
  const announcements: Announcement[] = (seed.announcements ?? []).map((a) => ({ ...a }));
  const preferences: NotificationPreference[] = (seed.preferences ?? []).map((p) => ({ ...p }));
  const notifications: Notification[] = (seed.notifications ?? []).map((n) => ({ ...n }));
  const emails: EmailOutbox[] = (seed.emails ?? []).map((e) => ({ ...e }));
  let seq = 0;

  const tx: AnnouncementPublishDb = {
    announcement: {
      async findMany(args) {
        const now = new Date();
        void now;
        const orClauses = args.where.OR ?? [];
        const requiredKind = (args.where as { kind?: "FEED" | "EMAIL_CAMPAIGN" }).kind;
        const matched = announcements.filter((row) => {
          if (requiredKind && row.kind !== requiredKind) return false;
          return orClauses.some((clause) => {
            if (clause.published === false && clause.scheduledAt) {
              const sched = clause.scheduledAt as { not?: null; lte?: Date };
              return !row.published && row.scheduledAt !== null && (!sched.lte || row.scheduledAt <= sched.lte);
            }
            if (clause.published === true && clause.notificationDispatchedAt === null) {
              return row.published && row.notificationDispatchedAt === null;
            }
            if (clause.published === true && clause.sendEmail === true && clause.emailDispatchedAt === null) {
              return row.published && row.sendEmail && row.emailDispatchedAt === null;
            }
            return false;
          });
        });
        return matched.slice(0, args.take ?? 25).map((r) => ({ id: r.id, published: r.published }));
      },
      async updateMany(args) {
        let count = 0;
        const requiredKind = (args.where as { kind?: "FEED" | "EMAIL_CAMPAIGN" }).kind;
        for (const row of announcements) {
          if (args.where.id && row.id !== args.where.id) continue;
          if (requiredKind && row.kind !== requiredKind) continue;
          if (args.where.published !== undefined && row.published !== args.where.published) continue;
          if (args.where.scheduledAt && typeof args.where.scheduledAt === "object") {
            const sched = args.where.scheduledAt as { not?: null; lte?: Date };
            if (!row.scheduledAt) continue;
            if (sched.lte && row.scheduledAt > sched.lte) continue;
          }
          if (typeof args.data.published === "boolean") row.published = args.data.published;
          if (args.data.publishedAt instanceof Date) row.publishedAt = args.data.publishedAt;
          count += 1;
        }
        return { count };
      },
      async findUnique(args) {
        const found = announcements.find((a) => a.id === args.where.id);
        return found ? { ...found } : null;
      },
      async update(args) {
        const row = announcements.find((a) => a.id === args.where.id);
        if (!row) throw new Error(`Missing announcement ${args.where.id}`);
        if (args.data.notificationDispatchedAt instanceof Date) {
          row.notificationDispatchedAt = args.data.notificationDispatchedAt;
        }
        if (args.data.emailDispatchedAt instanceof Date) {
          row.emailDispatchedAt = args.data.emailDispatchedAt;
        }
        row.updatedAt = new Date();
        return { ...row };
      },
    },
    user: {
      async findMany(args) {
        return users
          .filter((u) => matchesUserWhere(u, args.where))
          .map((u) => ({ id: u.id, email: u.email, name: u.name }));
      },
    },
    notificationPreference: {
      async findMany(args) {
        return preferences.filter(
          (p) => p.category === args.where.category && args.where.userId.in.includes(p.userId),
        );
      },
    },
    notification: {
      async createMany(args) {
        let count = 0;
        for (const item of args.data) {
          if (
            args.skipDuplicates &&
            item.dedupeKey &&
            notifications.some((n) => n.userId === item.userId && n.dedupeKey === item.dedupeKey)
          ) {
            continue;
          }
          notifications.push({
            id: `notif_${++seq}`,
            userId: item.userId,
            category: item.category,
            title: item.title,
            body: item.body,
            href: item.href ?? null,
            dedupeKey: item.dedupeKey ?? null,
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
        for (const item of args.data) {
          if (
            args.skipDuplicates &&
            item.dedupeKey &&
            item.toUserId &&
            emails.some((e) => e.toUserId === item.toUserId && e.dedupeKey === item.dedupeKey)
          ) {
            continue;
          }
          const created = new Date();
          const id = `email_${++seq}`;
          emails.push({
            id,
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
            nextAttemptAt: created,
            sentAt: null,
            createdAt: created,
            updatedAt: created,
          });
          inserted.push({ id });
        }
        return inserted;
      },
    },
    async $transaction(fn) {
      return fn(tx);
    },
  };

  return { db: tx, announcements, notifications, emails };
}

function makeAnnouncement(overrides: Partial<Announcement> = {}): Announcement {
  const createdAt = new Date("2026-12-01T00:00:00Z");
  return {
    id: "ann_1",
    kind: "FEED",
    subject: "Mid-season update",
    body: "Check the **updated timeline** on Mergio.",
    audience: "EVERYONE",
    optedInOnly: false,
    status: "DRAFT",
    recipientCount: null,
    createdById: "org_1",
    sentById: null,
    sentAt: null,
    published: false,
    publishedAt: null,
    scheduledAt: null,
    pinned: false,
    sendEmail: false,
    notificationDispatchedAt: null,
    emailDispatchedAt: null,
    createdAt,
    updatedAt: createdAt,
    ...overrides,
  };
}

const sampleUsers: MemoryUser[] = [
  {
    id: "contrib_1",
    email: "c1@example.com",
    name: "Contrib One",
    bannedAt: null,
    registrations: [{ role: "CONTRIBUTOR", status: "APPROVED" }],
  },
  {
    id: "mentor_1",
    email: "m1@example.com",
    name: "Mentor One",
    bannedAt: null,
    registrations: [{ role: "MENTOR", status: "APPROVED" }],
  },
  {
    id: "pa_1",
    email: "pa1@example.com",
    name: "PA One",
    bannedAt: null,
    registrations: [{ role: "MAINTAINER", status: "APPROVED" }],
  },
  {
    id: "pending_maint",
    email: "pmaint@example.com",
    name: "Pending Maintainer",
    bannedAt: null,
    registrations: [{ role: "MAINTAINER", status: "PENDING" }],
  },
  {
    id: "pending_mentor",
    email: "pm@example.com",
    name: "Pending Mentor",
    bannedAt: null,
    registrations: [{ role: "MENTOR", status: "PENDING" }],
  },
  {
    id: "banned_contrib",
    email: "banned@example.com",
    name: "Banned User",
    bannedAt: new Date("2026-11-30T00:00:00Z"),
    registrations: [{ role: "CONTRIBUTOR", status: "APPROVED" }],
  },
];

describe("announcement audience resolution (mocked unit tests)", () => {
  test("visibleAudiencesForRoles restricts visitors and distinguishes MAINTAINERS vs PROJECT_ADMINS", () => {
    assert.deepEqual(visibleAudiencesForRoles(["VISITOR"]), ["EVERYONE"]);
    assert.deepEqual(visibleAudiencesForRoles(["VISITOR", "CONTRIBUTOR"]), ["EVERYONE", "CONTRIBUTORS"]);
    assert.deepEqual(
      visibleAudiencesForRoles(["VISITOR"], { hasMaintainerRegistration: true }),
      ["EVERYONE", "MAINTAINERS"],
    );
    assert.deepEqual(visibleAudiencesForRoles(["VISITOR", "MENTOR", "PROJECT_ADMIN"]), [
      "EVERYONE",
      "MENTORS",
      "MAINTAINERS",
      "PROJECT_ADMINS",
    ]);
    assert.deepEqual(visibleAudiencesForRoles(["VISITOR", "ORGANIZER"]), [
      "EVERYONE",
      "CONTRIBUTORS",
      "MENTORS",
      "MAINTAINERS",
      "PROJECT_ADMINS",
    ]);
  });

  test("userWhereForAnnouncementAudience excludes banned users and targets each role cohort accurately", () => {
    const cases: Array<[AnnouncementAudience, string[]]> = [
      ["EVERYONE", ["contrib_1", "mentor_1", "pa_1", "pending_maint", "pending_mentor"]],
      ["CONTRIBUTORS", ["contrib_1"]],
      ["MENTORS", ["mentor_1"]],
      ["MAINTAINERS", ["pa_1", "pending_maint"]],
      ["PROJECT_ADMINS", ["pa_1"]],
    ];

    for (const [audience, expectedIds] of cases) {
      const where = userWhereForAnnouncementAudience(audience);
      const matched = sampleUsers.filter((u) => matchesUserWhere(u, where)).map((u) => u.id);
      assert.deepEqual(matched, expectedIds);
    }
  });
});

describe("announcement publishing, preferences, deduplication, and scheduling (mocked unit tests)", () => {
  test("publishes announcement, enforces category preferences, and attaches unsubscribe footer", async () => {
    const saved = {
      NOTIFICATION_UNSUBSCRIBE_SECRET: process.env.NOTIFICATION_UNSUBSCRIBE_SECRET,
      BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
    };
    process.env.NOTIFICATION_UNSUBSCRIBE_SECRET = "test-secret-for-unsubscribe-hmac-32chars";
    process.env.BETTER_AUTH_URL = "https://mergio.in";

    try {
      const store = makeMockAnnouncementDb({
        users: sampleUsers,
        announcements: [
          makeAnnouncement({ id: "ann_email", audience: "EVERYONE", sendEmail: true }),
        ],
        preferences: [
          {
            id: "pref_1",
            userId: "contrib_1",
            category: "announcement",
            inAppEnabled: false,
            emailEnabled: true,
            updatedAt: new Date(),
          },
          {
            id: "pref_2",
            userId: "mentor_1",
            category: "announcement",
            inAppEnabled: true,
            emailEnabled: false,
            updatedAt: new Date(),
          },
        ],
      });

      const res = await publishAnnouncement(store.db, "ann_email", {
        now: new Date("2026-12-01T02:00:00Z"),
      });

      assert.equal(res.ok, true);
      if (!res.ok) return;
      assert.equal(res.published, true);
      assert.equal(res.alreadyPublished, false);
      // 5 non-banned users minus contrib_1 (in-app muted) = 4 notifications
      assert.equal(res.notificationCount, 4);
      assert.equal(store.notifications.some((n) => n.userId === "contrib_1"), false);
      assert.ok(store.notifications.every((n) => n.category === "announcement"));
      assert.ok(store.notifications.every((n) => n.dedupeKey === announcementDedupeKey("ann_email")));

      // 5 non-banned users minus mentor_1 (email muted) = 4 queued emails
      assert.equal(res.emailIds.length, 4);
      assert.equal(store.emails.some((e) => e.toUserId === "mentor_1"), false);
      assert.ok(store.emails.every((e) => e.dedupeKey === announcementDedupeKey("ann_email")));
      assert.ok(store.emails.every((e) => e.kind === "BULK"));
      assert.match(store.emails[0]?.text ?? "", /\/api\/v1\/unsubscribe\?token=/);
    } finally {
      if (saved.NOTIFICATION_UNSUBSCRIBE_SECRET === undefined) {
        delete process.env.NOTIFICATION_UNSUBSCRIBE_SECRET;
      } else {
        process.env.NOTIFICATION_UNSUBSCRIBE_SECRET = saved.NOTIFICATION_UNSUBSCRIBE_SECRET;
      }
      if (saved.BETTER_AUTH_URL === undefined) delete process.env.BETTER_AUTH_URL;
      else process.env.BETTER_AUTH_URL = saved.BETTER_AUTH_URL;
    }
  });

  test("prevents duplicate publishing and duplicate notifications/emails on repeated calls", async () => {
    const store = makeMockAnnouncementDb({
      users: sampleUsers,
      announcements: [makeAnnouncement({ id: "ann_dup", audience: "CONTRIBUTORS", sendEmail: true })],
    });

    const first = await publishAnnouncement(store.db, "ann_dup", {
      now: new Date("2026-12-01T02:00:00Z"),
    });
    const second = await publishAnnouncement(store.db, "ann_dup", {
      now: new Date("2026-12-01T02:01:00Z"),
    });

    assert.equal(first.ok && first.published, true);
    assert.equal(second.ok && second.alreadyPublished, true);
    assert.equal(second.ok ? second.notificationCount : -1, 0);
    assert.equal(second.ok ? second.emailIds.length : -1, 0);
    assert.equal(store.notifications.length, 1);
    assert.equal(store.emails.length, 1);
  });

  test("publishDueAnnouncements publishes due scheduled rows only and recovers partial dispatch on restart", async () => {
    const now = new Date("2026-12-01T05:00:00Z");
    const store = makeMockAnnouncementDb({
      users: sampleUsers,
      announcements: [
        makeAnnouncement({
          id: "ann_due",
          audience: "MENTORS",
          scheduledAt: new Date("2026-12-01T04:59:00Z"),
          sendEmail: true,
        }),
        makeAnnouncement({
          id: "ann_future",
          audience: "EVERYONE",
          scheduledAt: new Date("2026-12-01T06:00:00Z"),
        }),
        makeAnnouncement({
          id: "ann_crashed",
          audience: "EVERYONE",
          published: true,
          publishedAt: new Date("2026-12-01T04:00:00Z"),
          sendEmail: true,
          notificationDispatchedAt: new Date("2026-12-01T04:00:00Z"),
          emailDispatchedAt: null,
        }),
      ],
      emails: [
        // Pretend one email had already been written before a crash
        {
          id: "existing_email_1",
          toEmail: "c1@example.com",
          toUserId: "contrib_1",
          category: "announcement",
          templateKey: null,
          kind: "BULK",
          unsubscribeUrl: null,
          announcementId: "ann_crashed",
          invitationId: null,
          subject: "Mid-season update",
          text: "Already queued",
          html: "<p>Already queued</p>",
          dedupeKey: announcementDedupeKey("ann_crashed"),
          status: "PENDING",
          attempts: 0,
          lastError: null,
          lockedAt: null,
          nextAttemptAt: now,
          sentAt: null,
          createdAt: now,
          updatedAt: now,
        },
      ],
    });

    const summary = await publishDueAnnouncements(store.db, now);

    assert.equal(summary.publishedCount, 1);
    assert.equal(summary.recoveredCount, 1);
    assert.equal(store.announcements.find((a) => a.id === "ann_due")?.published, true);
    assert.equal(store.announcements.find((a) => a.id === "ann_future")?.published, false);
    assert.ok(store.announcements.find((a) => a.id === "ann_crashed")?.emailDispatchedAt);
    // ann_due -> 1 mentor email; ann_crashed -> 5 everyone minus 1 existing = 4 new emails (total 6)
    assert.equal(store.emails.length, 6);

    // Running again after restart does nothing
    const repeat = await publishDueAnnouncements(store.db, new Date(now.getTime() + 10_000));
    assert.equal(repeat.checked, 0);
    assert.equal(store.emails.length, 6);
  });

  test("publishAnnouncement and publishDueAnnouncements never publish EMAIL_CAMPAIGN rows", async () => {
    const now = new Date("2026-12-01T05:00:00Z");
    const store = makeMockAnnouncementDb({
      users: sampleUsers,
      announcements: [
        makeAnnouncement({
          id: "camp_due_ignored",
          kind: "EMAIL_CAMPAIGN",
          scheduledAt: new Date("2026-12-01T01:00:00Z"),
          sendEmail: true,
        }),
      ],
    });

    const summary = await publishDueAnnouncements(store.db, now);
    assert.equal(summary.checked, 0);
    assert.equal(summary.publishedCount, 0);

    const direct = await publishAnnouncement(store.db, "camp_due_ignored", { now });
    assert.equal(direct.ok, false);
    assert.equal(store.announcements[0]?.published, false);
    assert.equal(store.notifications.length, 0);
    assert.equal(store.emails.length, 0);
  });
});
