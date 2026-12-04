import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { AnnouncementAudience, AnnouncementKind } from "@repo/db";
import type { AnnouncementWithAuthor } from "@repo/db/announcements";
import { createAnnouncementSchema, updateAnnouncementSchema } from "./announcements-schema";
import { listPublicAnnouncements, type AnnouncementsReadDb } from "./announcements-service";

function makeInMemoryReadDb(seed: AnnouncementWithAuthor[] = []) {
  const rows = seed.map((row) => ({ ...row }));
  const db = {
    announcement: {
      async findMany(args: {
        where?: {
          kind?: AnnouncementKind;
          published?: boolean;
          audience?: AnnouncementAudience | { in: AnnouncementAudience[] };
        };
      }) {
        const filtered = rows.filter((row) => {
          if (args.where?.kind !== undefined && row.kind !== args.where.kind) return false;
          if (args.where?.published !== undefined && row.published !== args.where.published) {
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

        filtered.sort((a, b) => {
          if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
          const aTime = (a.publishedAt ?? a.createdAt).getTime();
          const bTime = (b.publishedAt ?? b.createdAt).getTime();
          return bTime - aTime;
        });

        return filtered;
      },
    },
  };
  return db as unknown as AnnouncementsReadDb;
}

function seedAnnouncement(
  overrides: Partial<AnnouncementWithAuthor> & { id: string },
): AnnouncementWithAuthor {
  const now = new Date("2026-12-01T10:00:00Z");
  return {
    kind: "FEED",
    subject: "Default Title",
    body: "Default announcement body.",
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
    createdAt: now,
    updatedAt: now,
    createdBy: { name: "Organizer", githubLogin: "org_1" },
    ...overrides,
  };
}

describe("public announcement schemas", () => {
  test("validates create/update schemas and rejects invalid combinations", () => {
    const emptyUpdate = updateAnnouncementSchema.safeParse({});
    assert.equal(emptyUpdate.success, false);

    const conflictingCreate = createAnnouncementSchema.safeParse({
      title: "Conflict",
      content: "Cannot both publishNow and schedule.",
      publishNow: true,
      scheduledAt: "2026-12-10T10:00:00Z",
    });
    assert.equal(conflictingCreate.success, false);
  });
});

describe("public announcement visibility and pinned ordering", () => {
  test("hides unpublished/scheduled rows, isolates email campaigns from feed views, and puts pinned first", async () => {
    const db = makeInMemoryReadDb([
      seedAnnouncement({
        id: "draft_1",
        subject: "Draft hidden",
        body: "Body",
      }),
      seedAnnouncement({
        id: "campaign_sent",
        kind: "EMAIL_CAMPAIGN",
        subject: "Email campaign blast",
        body: "Email body",
        published: true,
        publishedAt: new Date("2026-12-01T06:00:00Z"),
        status: "SENT",
      }),
      seedAnnouncement({
        id: "sched_1",
        subject: "Scheduled future",
        body: "Body",
        scheduledAt: new Date("2026-12-05T10:00:00Z"),
      }),
      seedAnnouncement({
        id: "pub_old_pinned",
        subject: "Old pinned",
        body: "Pinned body",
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

    const visitor = await listPublicAnnouncements(["VISITOR"], {}, db);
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
      db,
    );
    assert.equal(disallowed.ok, false);
    if (!disallowed.ok) assert.equal(disallowed.status, 403);

    const mentor = await listPublicAnnouncements(["VISITOR", "MENTOR"], {}, db);
    assert.equal(mentor.ok, true);
    if (mentor.ok) {
      assert.deepEqual(
        mentor.announcements.map((a) => a.id),
        ["pub_old_pinned", "pub_mentor_only", "pub_recent_everyone"],
      );
    }
  });
});
