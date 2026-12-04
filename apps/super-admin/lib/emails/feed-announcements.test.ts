import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Announcement, AnnouncementAudience, AnnouncementKind } from "@repo/db";
import {
  listEmailCampaignsInDb,
  listFeedAnnouncementsInDb,
  publishAnnouncement,
  type AnnouncementPublishDb,
  type AnnouncementWithAuthor,
  type EmailCampaignsReadDb,
  type FeedAnnouncementsAdminDb,
} from "@repo/db/announcements";
import {
  createSuperAdminFeedAnnouncement,
  deleteSuperAdminFeedAnnouncement,
  updateSuperAdminFeedAnnouncement,
} from "./feed-announcements";

function makeInMemoryDb(seed: AnnouncementWithAuthor[] = []) {
  const rows = seed.map((row) => ({ ...row }));
  const notifications: Array<{ userId: string; dedupeKey: string | null }> = [];
  const emails: Array<{ toUserId: string | null; dedupeKey: string | null }> = [];
  let seq = 0;

  function matchesWhere(row: AnnouncementWithAuthor, where: Record<string, unknown> = {}): boolean {
    if ("id" in where && row.id !== where.id) return false;
    if ("kind" in where && row.kind !== where.kind) return false;
    if ("published" in where && row.published !== where.published) return false;
    if ("scheduledAt" in where) {
      if (where.scheduledAt === null && row.scheduledAt !== null) return false;
      if (
        typeof where.scheduledAt === "object" &&
        where.scheduledAt !== null &&
        "not" in where.scheduledAt &&
        row.scheduledAt === null
      ) {
        return false;
      }
    }
    return true;
  }

  const users = [
    { id: "contrib_1", email: "c1@example.com", name: "Contrib One" },
    { id: "mentor_1", email: "m1@example.com", name: "Mentor One" },
  ];

  const tx = {
    announcement: {
      findMany: async (args: { where?: Record<string, unknown>; take?: number } = {}) =>
        rows
          .filter((row) => matchesWhere(row, args.where))
          .slice(0, args.take ?? 100),
      findUnique: async (args: { where: { id: string } }) =>
        rows.find((row) => row.id === args.where.id) ?? null,
      create: async (args: {
        data: {
          kind: AnnouncementKind;
          subject: string;
          body: string;
          audience: AnnouncementAudience;
          optedInOnly: boolean;
          createdById: string;
          pinned: boolean;
          sendEmail: boolean;
          scheduledAt: Date | null;
        };
      }) => {
        seq += 1;
        const now = new Date("2026-12-01T10:00:00Z");
        const created: AnnouncementWithAuthor = {
          id: `ann_${seq}`,
          kind: args.data.kind,
          subject: args.data.subject,
          body: args.data.body,
          audience: args.data.audience,
          optedInOnly: args.data.optedInOnly,
          status: "DRAFT",
          recipientCount: null,
          createdById: args.data.createdById,
          sentById: null,
          sentAt: null,
          published: false,
          publishedAt: null,
          scheduledAt: args.data.scheduledAt,
          pinned: args.data.pinned,
          sendEmail: args.data.sendEmail,
          notificationDispatchedAt: null,
          emailDispatchedAt: null,
          createdAt: now,
          updatedAt: now,
          createdBy: { name: "Organizer", githubLogin: "org1" },
        };
        rows.push(created);
        return created;
      },
      updateMany: async (args: {
        where: Record<string, unknown>;
        data: Partial<Announcement>;
      }) => {
        let count = 0;
        for (const row of rows) {
          if (!matchesWhere(row, args.where)) continue;
          Object.assign(row, args.data, { updatedAt: new Date("2026-12-01T11:00:00Z") });
          count += 1;
        }
        return { count };
      },
      update: async (args: { where: { id: string }; data: Partial<Announcement> }) => {
        const found = rows.find((row) => row.id === args.where.id);
        if (!found) throw new Error("Not found");
        Object.assign(found, args.data, { updatedAt: new Date("2026-12-01T11:00:00Z") });
        return found;
      },
      delete: async (args: { where: { id: string } }) => {
        const idx = rows.findIndex((row) => row.id === args.where.id);
        if (idx === -1) throw new Error("Not found");
        return rows.splice(idx, 1)[0]!;
      },
    },
    user: {
      findMany: async () => users,
    },
    notificationPreference: {
      findMany: async () => [
        {
          id: "pref_1",
          userId: "mentor_1",
          category: "announcement",
          inAppEnabled: true,
          emailEnabled: false,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
      ],
    },
    notification: {
      createMany: async (args: { data: Array<{ userId: string; dedupeKey?: string | null }> }) => {
        let inserted = 0;
        for (const item of args.data) {
          if (!notifications.some((n) => n.userId === item.userId && n.dedupeKey === item.dedupeKey)) {
            notifications.push({ userId: item.userId, dedupeKey: item.dedupeKey ?? null });
            inserted += 1;
          }
        }
        return { count: inserted };
      },
    },
    emailOutbox: {
      createManyAndReturn: async (args: {
        data: Array<{ toUserId?: string | null; dedupeKey?: string | null }>;
      }) => {
        const ids: Array<{ id: string }> = [];
        for (const item of args.data) {
          if (emails.some((e) => e.toUserId === item.toUserId && e.dedupeKey === item.dedupeKey)) {
            continue;
          }
          emails.push({ toUserId: item.toUserId ?? null, dedupeKey: item.dedupeKey ?? null });
          ids.push({ id: `email_${emails.length}` });
        }
        return ids;
      },
    },
  };

  const db = {
    ...tx,
    $transaction: async <T>(fn: (inner: typeof tx) => Promise<T>) => fn(tx),
  };

  return {
    rows,
    notifications,
    emails,
    db: db as unknown as FeedAnnouncementsAdminDb,
  };
}

describe("super-admin consolidated feed announcements", () => {
  const admin = { id: "admin_1", isAdmin: true };

  test("enforces admin authorization and validates scheduling inputs", async () => {
    const store = makeInMemoryDb();

    const unauth = await createSuperAdminFeedAnnouncement(null, {}, store.db);
    assert.equal(unauth.ok, false);
    if (!unauth.ok) assert.equal(unauth.status, 401);

    const nonAdmin = await createSuperAdminFeedAnnouncement({ id: "u1", isAdmin: false }, {}, store.db);
    assert.equal(nonAdmin.ok, false);
    if (!nonAdmin.ok) assert.equal(nonAdmin.status, 403);

    const pastSchedule = await createSuperAdminFeedAnnouncement(
      admin,
      {
        title: "Old schedule",
        content: "Body",
        scheduledAt: "2026-11-01T00:00:00Z",
      },
      store.db,
      new Date("2026-12-01T10:00:00Z"),
    );
    assert.equal(pastSchedule.ok, false);
    if (!pastSchedule.ok) assert.equal(pastSchedule.status, 400);

    const bothFlags = await createSuperAdminFeedAnnouncement(
      admin,
      {
        title: "Invalid flags",
        content: "Body",
        publishNow: true,
        scheduledAt: "2026-12-10T00:00:00Z",
      },
      store.db,
    );
    assert.equal(bothFlags.ok, false);
    if (!bothFlags.ok) assert.equal(bothFlags.status, 400);
  });

  test("publishes pinned feed announcement with optional email blast and protects post-publish fields", async () => {
    const store = makeInMemoryDb();
    const now = new Date("2026-12-01T10:00:00Z");

    const created = await createSuperAdminFeedAnnouncement(
      admin,
      {
        title: "Week 2 Checkpoint",
        content: "Please check updated scoring rules.",
        audience: "EVERYONE",
        pinned: true,
        sendEmail: true,
        publishNow: true,
      },
      store.db,
      now,
    );

    assert.equal(created.ok, true);
    if (!created.ok) return;

    assert.equal(created.announcement.published, true);
    assert.equal(created.announcement.pinned, true);
    assert.equal(created.notificationCount, 2);
    // mentor_1 opted out of announcement emails, so only contrib_1 gets an outbox row.
    assert.equal(created.emailIds.length, 1);

    // Changing audience after publish is rejected cleanly.
    const badPatch = await updateSuperAdminFeedAnnouncement(
      admin,
      created.announcement.id,
      { audience: "MENTORS" },
      store.db,
      now,
    );
    assert.equal(badPatch.ok, false);
    if (!badPatch.ok) assert.equal(badPatch.status, 409);

    // Content & pin updates remain allowed after publish.
    const unpinned = await updateSuperAdminFeedAnnouncement(
      admin,
      created.announcement.id,
      { pinned: false, title: "Week 2 Checkpoint (Updated)" },
      store.db,
      now,
    );
    assert.equal(unpinned.ok, true);
    if (unpinned.ok) {
      assert.equal(unpinned.announcement.pinned, false);
      assert.equal(unpinned.announcement.title, "Week 2 Checkpoint (Updated)");
    }
  });

  test("keeps FEED and EMAIL_CAMPAIGN records strictly separated across super-admin views", async () => {
    const now = new Date("2026-12-01T10:00:00Z");
    const store = makeInMemoryDb([
      {
        id: "camp_1",
        kind: "EMAIL_CAMPAIGN",
        subject: "Email campaign blast",
        body: "Campaign body",
        audience: "EVERYONE",
        optedInOnly: true,
        status: "DRAFT",
        recipientCount: null,
        createdById: "admin_1",
        sentById: null,
        sentAt: null,
        published: false,
        publishedAt: null,
        scheduledAt: null,
        pinned: false,
        sendEmail: false,
        notificationDispatchedAt: null,
        emailDispatchedAt: null,
        createdAt: now,
        updatedAt: now,
        createdBy: { name: "Organizer", githubLogin: "org1" },
      },
    ]);

    const feedDraft = await createSuperAdminFeedAnnouncement(
      admin,
      {
        title: "Scheduled feed post",
        content: "Scheduled body",
        audience: "PROJECT_ADMINS",
        pinned: false,
        sendEmail: false,
        publishNow: false,
        scheduledAt: "2026-12-05T12:00:00Z",
      },
      store.db,
      now,
    );
    assert.equal(feedDraft.ok, true);

    const feedList = await listFeedAnnouncementsInDb({}, store.db);
    assert.equal(feedList.length, 1);
    assert.equal(feedList[0]?.title, "Scheduled feed post");

    const campaigns = await listEmailCampaignsInDb({
      announcement: {
        findMany: async () =>
          store.rows
            .filter((r) => r.kind === "EMAIL_CAMPAIGN")
            .map((r) => ({ ...r, createdBy: { name: "Org" }, sentBy: null })),
      },
    } as unknown as EmailCampaignsReadDb);
    assert.equal(campaigns.length, 1);
    assert.equal(campaigns[0]?.id, "camp_1");

    // Feed mutations cannot touch EMAIL_CAMPAIGN rows.
    const editCampaign = await updateSuperAdminFeedAnnouncement(
      admin,
      "camp_1",
      { title: "Hijack" },
      store.db,
      now,
    );
    assert.equal(editCampaign.ok, false);
    if (!editCampaign.ok) assert.equal(editCampaign.status, 404);

    const deleteCampaign = await deleteSuperAdminFeedAnnouncement(admin, "camp_1", store.db);
    assert.equal(deleteCampaign.ok, false);
    if (!deleteCampaign.ok) assert.equal(deleteCampaign.status, 404);
  });

  test("concurrent manual publishNow and scheduled publish never duplicate dispatches", async () => {
    const dueTime = new Date("2026-12-01T12:00:00Z");
    const store = makeInMemoryDb([
      {
        id: "race_1",
        kind: "FEED",
        subject: "Scheduled Title",
        body: "Scheduled Body",
        audience: "EVERYONE",
        optedInOnly: false,
        status: "DRAFT",
        recipientCount: null,
        createdById: "admin_1",
        sentById: null,
        sentAt: null,
        published: false,
        publishedAt: null,
        scheduledAt: new Date("2026-12-01T11:55:00Z"),
        pinned: false,
        sendEmail: true,
        notificationDispatchedAt: null,
        emailDispatchedAt: null,
        createdAt: new Date("2026-12-01T10:00:00Z"),
        updatedAt: new Date("2026-12-01T10:00:00Z"),
        createdBy: { name: "Organizer", githubLogin: "org1" },
      },
    ]);

    const manual = await updateSuperAdminFeedAnnouncement(
      admin,
      "race_1",
      { title: "Edited Manual Title", publishNow: true },
      store.db,
      dueTime,
    );
    const worker = await publishAnnouncement(
      store.db as unknown as AnnouncementPublishDb,
      "race_1",
      { now: dueTime, requireDue: true },
    );

    assert.equal(manual.ok, true);
    if (manual.ok) {
      assert.equal(manual.announcement.published, true);
      assert.equal(manual.announcement.scheduledAt, null);
    }
    assert.equal(worker.ok && worker.alreadyPublished, true);
    assert.equal(store.notifications.length, 2);
    assert.equal(store.emails.length, 1);
  });
});
