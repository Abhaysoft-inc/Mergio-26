import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { Announcement, AnnouncementAudience, AnnouncementKind } from "@repo/db";
import { publishAnnouncement } from "@repo/db/announcements";
import { createAnnouncementSchema, updateAnnouncementSchema } from "./announcements-schema";
import {
  createAdminAnnouncement,
  deleteAdminAnnouncement,
  listAdminAnnouncements,
  listEmailCampaigns,
  listPublicAnnouncements,
  updateAdminAnnouncement,
  type AnnouncementWithAuthor,
  type AnnouncementsAdminDb,
  type AnnouncementsReadDb,
  type EmailCampaignsReadDb,
} from "./announcements-service";

function makeInMemoryServiceDb(seed: AnnouncementWithAuthor[] = []) {
  const rows = seed.map((row) => ({ ...row }));
  const notifications: Array<{ userId: string; dedupeKey: string | null }> = [];
  const emails: Array<{ toUserId: string | null; dedupeKey: string | null }> = [];
  let seq = 0;
  let txDepth = 0;
  let maxTxDepth = 0;
  let txQueue = Promise.resolve();

  const db = {
    announcement: {
      async findMany(args: {
        where?: {
          kind?: AnnouncementKind;
          published?: boolean;
          status?: "DRAFT" | "SENT";
          OR?: Array<{ published?: boolean; status?: "DRAFT" | "SENT" }>;
          audience?: AnnouncementAudience | { in: AnnouncementAudience[] };
          scheduledAt?: null | { not: null };
        };
        orderBy?: Array<Record<string, "asc" | "desc">> | { createdAt: "desc" };
      }) {
        let filtered = rows.filter((row) => {
          if (args.where?.kind !== undefined && row.kind !== args.where.kind) {
            return false;
          }
          if (args.where?.published !== undefined && row.published !== args.where.published) {
            return false;
          }
          if (args.where?.status !== undefined && row.status !== args.where.status) {
            return false;
          }
          if (args.where?.OR) {
            const orMatch = args.where.OR.some(
              (c) =>
                (c.published === undefined || row.published === c.published) &&
                (c.status === undefined || row.status === c.status),
            );
            if (!orMatch) return false;
          }
          if (args.where?.scheduledAt === null && row.scheduledAt !== null) return false;
          if (
            args.where?.scheduledAt &&
            typeof args.where.scheduledAt === "object" &&
            args.where.scheduledAt.not === null &&
            row.scheduledAt === null
          ) {
            return false;
          }
          if (args.where?.audience) {
            if (typeof args.where.audience === "string") {
              if (row.audience !== args.where.audience) return false;
            } else if (!args.where.audience.in.includes(row.audience)) {
              return false;
            }
          }
          return true;
        });

        // Sort pinned desc, publishedAt desc, createdAt desc for public feed
        if (Array.isArray(args.orderBy) && args.orderBy.some((o) => "pinned" in o) && !args.orderBy.some((o) => "published" in o)) {
          filtered = filtered.sort((a, b) => {
            if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
            const at = (a.publishedAt ?? a.createdAt).getTime();
            const bt = (b.publishedAt ?? b.createdAt).getTime();
            return bt - at;
          });
        }
        return filtered.map((r) => ({ ...r, sentBy: null }));
      },
      async findUnique(args: { where: { id: string } }) {
        const found = rows.find((r) => r.id === args.where.id);
        return found ? { ...found } : null;
      },
      async create(args: {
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
      }) {
        const now = new Date("2026-12-01T00:00:00Z");
        const row: AnnouncementWithAuthor = {
          id: `ann_${++seq}`,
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
        rows.push(row);
        return { ...row };
      },
      async updateMany(args: {
        where: { id?: string; kind?: AnnouncementKind; published?: boolean; scheduledAt?: { not?: null; lte?: Date } };
        data: Partial<Announcement>;
      }) {
        let count = 0;
        for (const row of rows) {
          if (args.where.id && row.id !== args.where.id) continue;
          if (args.where.kind !== undefined && row.kind !== args.where.kind) continue;
          if (args.where.published !== undefined && row.published !== args.where.published) continue;
          if (args.where.scheduledAt) {
            if (!row.scheduledAt) continue;
            if (args.where.scheduledAt.lte && row.scheduledAt > args.where.scheduledAt.lte) continue;
          }
          Object.assign(row, args.data, { updatedAt: new Date() });
          count += 1;
        }
        return { count };
      },
      async update(args: { where: { id: string }; data: Partial<Announcement> }) {
        const row = rows.find((r) => r.id === args.where.id);
        if (!row) throw new Error("Missing row");
        Object.assign(row, args.data, { updatedAt: new Date() });
        return { ...row };
      },
      async delete(args: { where: { id: string } }) {
        const idx = rows.findIndex((r) => r.id === args.where.id);
        if (idx === -1) throw new Error("Missing row");
        const [removed] = rows.splice(idx, 1);
        return removed!;
      },
    },
    user: {
      async findMany() {
        return [{ id: "u1", email: "u1@example.com", name: "User 1" }];
      },
    },
    notificationPreference: {
      async findMany() {
        return [];
      },
    },
    notification: {
      async createMany(args: { data: Array<{ userId: string; dedupeKey?: string | null }>; skipDuplicates?: boolean }) {
        let count = 0;
        for (const item of args.data) {
          if (
            args.skipDuplicates &&
            item.dedupeKey &&
            notifications.some((n) => n.userId === item.userId && n.dedupeKey === item.dedupeKey)
          ) {
            continue;
          }
          notifications.push({ userId: item.userId, dedupeKey: item.dedupeKey ?? null });
          count += 1;
        }
        return { count };
      },
    },
    emailOutbox: {
      async createManyAndReturn(args: {
        data: Array<{ toUserId?: string | null; dedupeKey?: string | null }>;
        skipDuplicates?: boolean;
      }) {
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
          emails.push({ toUserId: item.toUserId ?? null, dedupeKey: item.dedupeKey ?? null });
          inserted.push({ id: `em_${emails.length}` });
        }
        return inserted;
      },
    },
    async $transaction<T>(fn: (tx: unknown) => Promise<T>): Promise<T> {
      const prev = txQueue;
      let release!: () => void;
      txQueue = new Promise<void>((resolve) => {
        release = resolve;
      });
      await prev;
      txDepth += 1;
      maxTxDepth = Math.max(maxTxDepth, txDepth);
      try {
        return await fn(db);
      } finally {
        txDepth -= 1;
        release();
      }
    },
  };

  return {
    rows,
    notifications,
    emails,
    getMaxTxDepth: () => maxTxDepth,
    readDb: db as unknown as AnnouncementsReadDb,
    adminDb: db as unknown as AnnouncementsAdminDb,
  };
}

const organizer = { id: "org_1", staffRole: "ORGANIZER", isAdmin: false, isSuperAdmin: false };
const contributor = { id: "c_1", staffRole: null, isAdmin: false, isSuperAdmin: false };

describe("announcement validation and authorization (mocked unit tests)", () => {
  test("validates create/update schemas and rejects invalid combinations", () => {
    assert.equal(
      createAnnouncementSchema.safeParse({ title: "Hi", content: "Body" }).success,
      false,
    );
    assert.equal(
      createAnnouncementSchema.safeParse({
        title: "Valid title",
        content: "Body",
        publishNow: true,
        scheduledAt: "2026-12-02T10:00:00.000Z",
      }).success,
      false,
    );
    assert.equal(updateAnnouncementSchema.safeParse({}).success, false);
    assert.equal(
      createAnnouncementSchema.safeParse({
        title: "Valid title",
        content: "Body",
        audience: "MENTORS",
        pinned: true,
        sendEmail: true,
      }).success,
      true,
    );
  });

  test("enforces organizer authorization on admin operations", async () => {
    const store = makeInMemoryServiceDb();
    assert.equal((await listAdminAnnouncements(null, {}, store.adminDb)).ok, false);
    const nonOrg = await createAdminAnnouncement(
      contributor,
      { title: "Blocked", content: "Nope" },
      store.adminDb,
    );
    assert.equal(nonOrg.ok, false);
    if (!nonOrg.ok) assert.equal(nonOrg.status, 403);

    const badDelete = await deleteAdminAnnouncement(contributor, "ann_1", store.adminDb);
    assert.equal(badDelete.ok, false);
    if (!badDelete.ok) assert.equal(badDelete.status, 403);
  });

  test("rejects past scheduledAt and blocks changing audience/sendEmail after publish", async () => {
    const store = makeInMemoryServiceDb();
    const now = new Date("2026-12-01T10:00:00Z");

    const past = await createAdminAnnouncement(
      organizer,
      {
        title: "Too late",
        content: "Body",
        scheduledAt: "2026-12-01T09:59:00.000Z",
      },
      store.adminDb,
      now,
    );
    assert.equal(past.ok, false);
    if (!past.ok) assert.equal(past.status, 400);

    const created = await createAdminAnnouncement(
      organizer,
      {
        title: "Published announcement",
        content: "Body",
        audience: "CONTRIBUTORS",
        sendEmail: true,
        publishNow: true,
      },
      store.adminDb,
      now,
    );
    assert.equal(created.ok, true);
    if (!created.ok) return;

    // Duplicate publishNow rejected with 409
    const dupPublish = await updateAdminAnnouncement(
      organizer,
      created.announcement.id,
      { publishNow: true },
      store.adminDb,
      now,
    );
    assert.equal(dupPublish.ok, false);
    if (!dupPublish.ok) assert.equal(dupPublish.status, 409);

    // Changing audience after publish rejected with 409
    const changeAudience = await updateAdminAnnouncement(
      organizer,
      created.announcement.id,
      { audience: "EVERYONE" },
      store.adminDb,
      now,
    );
    assert.equal(changeAudience.ok, false);
    if (!changeAudience.ok) assert.equal(changeAudience.status, 409);

    // Pinning and editing content remain allowed
    const pinUpdate = await updateAdminAnnouncement(
      organizer,
      created.announcement.id,
      { pinned: true, title: "Updated title" },
      store.adminDb,
      now,
    );
    assert.equal(pinUpdate.ok, true);
    if (pinUpdate.ok) {
      assert.equal(pinUpdate.announcement.pinned, true);
      assert.equal(pinUpdate.announcement.title, "Updated title");
    }
  });
});

describe("public announcement visibility and pinned ordering (mocked unit tests)", () => {
  const seedAnnouncement = (overrides: Partial<AnnouncementWithAuthor> & { id: string }): AnnouncementWithAuthor => ({
    kind: "FEED",
    subject: "Announcement",
    body: "Body",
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
    createdAt: new Date("2026-12-01T00:00:00Z"),
    updatedAt: new Date("2026-12-01T00:00:00Z"),
    createdBy: { name: "Org", githubLogin: "org1" },
    ...overrides,
  });

  test("hides unpublished/scheduled rows, isolates email campaigns from feed views, and puts pinned first", async () => {
    const store = makeInMemoryServiceDb([
      seedAnnouncement({
        id: "draft_1",
        subject: "Secret feed draft",
        body: "Hidden",
        pinned: true,
      }),
      seedAnnouncement({
        id: "campaign_draft",
        kind: "EMAIL_CAMPAIGN",
        subject: "",
        body: "Hi {{firstName}},\n\nCampaign draft",
        optedInOnly: true,
        status: "DRAFT",
      }),
      seedAnnouncement({
        id: "campaign_sent",
        kind: "EMAIL_CAMPAIGN",
        subject: "Email campaign only",
        body: "Sent only by email",
        optedInOnly: true,
        status: "SENT",
        sentAt: new Date("2026-12-01T00:30:00Z"),
      }),
      seedAnnouncement({
        id: "sched_1",
        subject: "Future announcement",
        body: "Hidden",
        scheduledAt: new Date("2026-12-02T00:00:00Z"),
        createdAt: new Date("2026-12-01T01:00:00Z"),
        updatedAt: new Date("2026-12-01T01:00:00Z"),
      }),
      seedAnnouncement({
        id: "pub_old_pinned",
        subject: "Pinned announcement",
        body: "Important",
        published: true,
        publishedAt: new Date("2026-11-30T10:00:00Z"),
        pinned: true,
        notificationDispatchedAt: new Date("2026-11-30T10:00:00Z"),
        createdAt: new Date("2026-11-30T10:00:00Z"),
        updatedAt: new Date("2026-11-30T10:00:00Z"),
      }),
      seedAnnouncement({
        id: "pub_recent_everyone",
        subject: "Recent general",
        body: "Body",
        published: true,
        publishedAt: new Date("2026-12-01T04:00:00Z"),
        notificationDispatchedAt: new Date("2026-12-01T04:00:00Z"),
        createdAt: new Date("2026-12-01T04:00:00Z"),
        updatedAt: new Date("2026-12-01T04:00:00Z"),
      }),
      seedAnnouncement({
        id: "pub_mentor_only",
        subject: "Mentor briefing",
        body: "Mentors only",
        audience: "MENTORS",
        published: true,
        publishedAt: new Date("2026-12-01T05:00:00Z"),
        notificationDispatchedAt: new Date("2026-12-01T05:00:00Z"),
        createdAt: new Date("2026-12-01T05:00:00Z"),
        updatedAt: new Date("2026-12-01T05:00:00Z"),
      }),
    ]);

    const adminAll = await listAdminAnnouncements(organizer, {}, store.adminDb);
    assert.equal(adminAll.ok, true);
    if (adminAll.ok) {
      assert.equal(adminAll.announcements.some((a) => a.id.startsWith("campaign_")), false);
    }

    const adminDrafts = await listAdminAnnouncements(organizer, { status: "draft" }, store.adminDb);
    assert.equal(adminDrafts.ok, true);
    if (adminDrafts.ok) {
      assert.deepEqual(
        adminDrafts.announcements.map((a) => a.id),
        ["draft_1"],
      );
    }

    const emailCampaigns = await listEmailCampaigns(store.readDb as unknown as EmailCampaignsReadDb);
    assert.deepEqual(
      emailCampaigns.map((c) => c.id),
      ["campaign_draft", "campaign_sent"],
    );

    // Feed mutations reject EMAIL_CAMPAIGN rows cleanly
    const campaignEditViaFeed = await updateAdminAnnouncement(
      organizer,
      "campaign_draft",
      { publishNow: true },
      store.adminDb,
    );
    assert.equal(campaignEditViaFeed.ok, false);
    if (!campaignEditViaFeed.ok) assert.equal(campaignEditViaFeed.status, 404);

    const campaignDeleteViaFeed = await deleteAdminAnnouncement(
      organizer,
      "campaign_draft",
      store.adminDb,
    );
    assert.equal(campaignDeleteViaFeed.ok, false);
    if (!campaignDeleteViaFeed.ok) assert.equal(campaignDeleteViaFeed.status, 404);

    const visitor = await listPublicAnnouncements(["VISITOR"], {}, store.readDb);
    assert.equal(visitor.ok, true);
    if (visitor.ok) {
      assert.deepEqual(
        visitor.announcements.map((a) => a.id),
        ["pub_old_pinned", "pub_recent_everyone"],
      );
    }

    const disallowed = await listPublicAnnouncements(
      ["VISITOR"],
      { audience: "MENTORS", isAuthenticated: true },
      store.readDb,
    );
    assert.equal(disallowed.ok, false);
    if (!disallowed.ok) assert.equal(disallowed.status, 403);

    const mentor = await listPublicAnnouncements(["VISITOR", "MENTOR"], {}, store.readDb);
    assert.equal(mentor.ok, true);
    if (mentor.ok) {
      assert.deepEqual(
        mentor.announcements.map((a) => a.id),
        ["pub_old_pinned", "pub_mentor_only", "pub_recent_everyone"],
      );
    }
  });

  test("concurrent manual publishNow and scheduled publish never nest transactions, mutate published rows, or duplicate dispatch", async () => {
    const dueTime = new Date("2026-12-01T12:00:00Z");
    const store = makeInMemoryServiceDb([
      seedAnnouncement({
        id: "race_1",
        subject: "Scheduled Title",
        body: "Scheduled Body",
        scheduledAt: new Date("2026-12-01T11:55:00Z"),
        sendEmail: true,
        createdAt: new Date("2026-12-01T10:00:00Z"),
        updatedAt: new Date("2026-12-01T10:00:00Z"),
      }),
    ]);

    const [schedResult, manualResult] = await Promise.all([
      publishAnnouncement(store.adminDb, "race_1", { now: dueTime, requireDue: true }),
      updateAdminAnnouncement(
        organizer,
        "race_1",
        { title: "Manual Override Title", publishNow: true },
        store.adminDb,
        dueTime,
      ),
    ]);

    assert.equal(store.getMaxTxDepth(), 1);
    assert.equal(schedResult.ok && schedResult.published, true);
    assert.equal(manualResult.ok, false);
    if (!manualResult.ok) assert.equal(manualResult.status, 409);
    // Scheduled subject and scheduledAt were preserved untouched, and dispatch happened exactly once.
    assert.equal(store.rows[0]?.subject, "Scheduled Title");
    assert.equal(store.notifications.length, 1);
    assert.equal(store.emails.length, 1);

    // Reverse order: manual edit + publishNow wins, then scheduled worker runs and sees alreadyPublished.
    const store2 = makeInMemoryServiceDb([
      seedAnnouncement({
        id: "race_2",
        subject: "Initial Scheduled Title",
        body: "Initial Body",
        scheduledAt: new Date("2026-12-01T11:55:00Z"),
        sendEmail: true,
        createdAt: new Date("2026-12-01T10:00:00Z"),
        updatedAt: new Date("2026-12-01T10:00:00Z"),
      }),
    ]);

    const [manualFirst, schedSecond] = await Promise.all([
      updateAdminAnnouncement(
        organizer,
        "race_2",
        { title: "Edited Manual Title", publishNow: true },
        store2.adminDb,
        dueTime,
      ),
      publishAnnouncement(store2.adminDb, "race_2", { now: dueTime, requireDue: true }),
    ]);

    assert.equal(store2.getMaxTxDepth(), 1);
    assert.equal(manualFirst.ok, true);
    if (manualFirst.ok) {
      assert.equal(manualFirst.announcement.title, "Edited Manual Title");
      assert.equal(manualFirst.announcement.published, true);
      assert.equal(manualFirst.announcement.scheduledAt, null);
    }
    assert.equal(schedSecond.ok && schedSecond.alreadyPublished, true);
    assert.equal(store2.notifications.length, 1);
    assert.equal(store2.emails.length, 1);
  });
});
