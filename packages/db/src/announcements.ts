import {
  Prisma,
  prisma,
  type Announcement,
  type AnnouncementAudience,
  type AnnouncementKind,
  type NotificationPreference,
} from "./index";
import { escapeHtml } from "./email";
import { notificationCategoryInfo } from "./notification-categories";
import { withUnsubscribeFooter } from "./notifications";
import { resolveUnsubscribeBaseUrl } from "./unsubscribe";

export const ANNOUNCEMENT_AUDIENCES = [
  "EVERYONE",
  "CONTRIBUTORS",
  "MENTORS",
  "MAINTAINERS",
  "PROJECT_ADMINS",
] as const satisfies readonly AnnouncementAudience[];

export function announcementDedupeKey(announcementId: string): string {
  return `announcement:${announcementId}`;
}

/**
 * Computes which published announcement audiences a viewer with `roles` may see.
 * Signed-out visitors and unregistered users only see `EVERYONE`.
 */
export function visibleAudiencesForRoles(
  roles: readonly string[],
  options: { hasMaintainerRegistration?: boolean } = {},
): AnnouncementAudience[] {
  if (roles.includes("ORGANIZER") || roles.includes("SUPER_ADMIN")) {
    return ["EVERYONE", "CONTRIBUTORS", "MENTORS", "MAINTAINERS", "PROJECT_ADMINS"];
  }
  const audiences: AnnouncementAudience[] = ["EVERYONE"];
  if (roles.includes("CONTRIBUTOR")) audiences.push("CONTRIBUTORS");
  if (roles.includes("MENTOR")) audiences.push("MENTORS");
  if (roles.includes("PROJECT_ADMIN") || options.hasMaintainerRegistration) {
    audiences.push("MAINTAINERS");
  }
  if (roles.includes("PROJECT_ADMIN")) audiences.push("PROJECT_ADMINS");
  return audiences;
}

/**
 * Prisma `UserWhereInput` selecting non-banned recipients belonging to `audience`.
 */
export function userWhereForAnnouncementAudience(
  audience: AnnouncementAudience,
): Prisma.UserWhereInput {
  switch (audience) {
    case "EVERYONE":
      return { bannedAt: null };
    case "CONTRIBUTORS":
      return {
        bannedAt: null,
        registrations: { some: { role: "CONTRIBUTOR", status: "APPROVED" } },
      };
    case "MENTORS":
      return {
        bannedAt: null,
        registrations: { some: { role: "MENTOR", status: "APPROVED" } },
      };
    case "MAINTAINERS":
      return {
        bannedAt: null,
        registrations: { some: { role: "MAINTAINER", status: { not: "REJECTED" } } },
      };
    case "PROJECT_ADMINS":
      return {
        bannedAt: null,
        registrations: { some: { role: "MAINTAINER", status: "APPROVED" } },
      };
  }
}

export function announcementPlainExcerpt(markdown: string, length = 180): string {
  const plain = markdown
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/[#>*_`~|-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!plain) return "";
  return plain.length > length ? `${plain.slice(0, length).replace(/\s+\S*$/, "")}…` : plain;
}

function formatSafeEmailHtml(title: string, content: string, feedUrl: string): string {
  const paragraphs = content
    .trim()
    .split(/\n{2,}/)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, "<br />")}</p>`)
    .join("");
  return `<h2 style="margin:0 0 12px">${escapeHtml(title)}</h2>${paragraphs}<p><a href="${escapeHtml(feedUrl)}">View all announcements on Mergio</a></p>`;
}

export type AnnouncementRecipient = {
  id: string;
  email: string;
  name: string;
};

export type AnnouncementPublishTx = {
  announcement: {
    updateMany: (args: {
      where: Prisma.AnnouncementWhereInput;
      data: Prisma.AnnouncementUpdateManyMutationInput;
    }) => Promise<{ count: number }>;
    findUnique: (args: {
      where: { id: string };
    }) => Promise<Announcement | null>;
    update: (args: {
      where: { id: string };
      data: Prisma.AnnouncementUpdateInput;
    }) => Promise<Announcement>;
  };
  user: {
    findMany: (args: {
      where: Prisma.UserWhereInput;
      select: { id: true; email: true; name: true };
    }) => Promise<AnnouncementRecipient[]>;
  };
  notificationPreference: {
    findMany: (args: {
      where: { category: string; userId: { in: string[] } };
    }) => Promise<NotificationPreference[]>;
  };
  notification: {
    createMany: (args: {
      data: Prisma.NotificationCreateManyInput[];
      skipDuplicates?: boolean;
    }) => Promise<{ count: number }>;
  };
  emailOutbox: {
    createManyAndReturn: (args: {
      select: { id: true };
      data: Prisma.EmailOutboxCreateManyInput[];
      skipDuplicates?: boolean;
    }) => Promise<Array<{ id: string }>>;
  };
};

export type AnnouncementPublishDb = AnnouncementPublishTx & {
  announcement: AnnouncementPublishTx["announcement"] & {
    findMany?: (args: {
      where: Prisma.AnnouncementWhereInput;
      orderBy?: Prisma.AnnouncementOrderByWithRelationInput[];
      take?: number;
      select?: { id: true; published: true };
    }) => Promise<Array<{ id: string; published: boolean }>>;
  };
  $transaction?: <T>(
    fn: (tx: AnnouncementPublishTx) => Promise<T>,
    options?: { timeout?: number },
  ) => Promise<T>;
};

export type PublishAnnouncementResult =
  | { ok: false; reason: "not_found" }
  | {
      ok: true;
      published: boolean;
      alreadyPublished: boolean;
      announcement: Announcement;
      notificationCount: number;
      emailIds: string[];
    };

async function runInTx<T>(
  db: AnnouncementPublishDb,
  fn: (tx: AnnouncementPublishTx) => Promise<T>,
): Promise<T> {
  if (typeof db.$transaction === "function") {
    return db.$transaction(fn, { timeout: 20_000 });
  }
  return fn(db);
}

/**
 * Core transactional publish & dispatch step executed inside an existing Prisma transaction (`tx`).
 * Exported separately from `publishAnnouncement()` so callers that combine pre-publish edits with
 * publishing can execute everything in one transaction without nested `$transaction` calls.
 */
export async function publishAnnouncementInTx(
  tx: AnnouncementPublishTx,
  announcementId: string,
  options: { now?: Date; requireDue?: boolean } = {},
): Promise<PublishAnnouncementResult> {
  const now = options.now ?? new Date();
  const categoryMeta = notificationCategoryInfo("announcement");
  const webBaseUrl = resolveUnsubscribeBaseUrl() ?? "https://mergio.in";

  const claimWhere: Prisma.AnnouncementWhereInput = options.requireDue
    ? { id: announcementId, kind: "FEED", published: false, scheduledAt: { not: null, lte: now } }
    : { id: announcementId, kind: "FEED", published: false };

  // Conditional update acts as an atomic publish claim so only one worker/admin
  // transitions published false -> true; crash recovery checks *DispatchedAt below.
  const claim = await tx.announcement.updateMany({
    where: claimWhere,
    data: {
      published: true,
      publishedAt: now,
    },
  });

  const announcement = await tx.announcement.findUnique({
    where: { id: announcementId },
  });
  if (!announcement || announcement.kind !== "FEED") {
    return { ok: false as const, reason: "not_found" as const };
  }

  if (claim.count === 0 && !announcement.published) {
    return {
      ok: true as const,
      published: false,
      alreadyPublished: false,
      announcement,
      notificationCount: 0,
      emailIds: [],
    };
  }

  const needsInApp =
    Boolean(categoryMeta?.supportsInApp) && announcement.notificationDispatchedAt === null;
  const needsEmail =
    announcement.sendEmail &&
    Boolean(categoryMeta?.supportsEmail) &&
    announcement.emailDispatchedAt === null;

  if (!needsInApp && !needsEmail) {
    return {
      ok: true as const,
      published: false,
      alreadyPublished: true,
      announcement,
      notificationCount: 0,
      emailIds: [],
    };
  }

  const recipients = await tx.user.findMany({
    where: userWhereForAnnouncementAudience(announcement.audience),
    select: { id: true, email: true, name: true },
  });

  const prefs =
    recipients.length > 0
      ? await tx.notificationPreference.findMany({
          where: {
            category: "announcement",
            userId: { in: recipients.map((user) => user.id) },
          },
        })
      : [];
  const prefByUser = new Map(prefs.map((pref) => [pref.userId, pref]));

  const dedupeKey = announcementDedupeKey(announcement.id);
  const feedUrl = `${webBaseUrl}/announcements#${announcement.id}`;
  const href = `/announcements#${announcement.id}`;

  let notificationCount = 0;
  if (needsInApp && recipients.length > 0) {
    const excerpt = announcementPlainExcerpt(announcement.body) || announcement.subject;
    const notifRows: Prisma.NotificationCreateManyInput[] = [];
    for (const recipient of recipients) {
      const pref = prefByUser.get(recipient.id);
      if (pref && !pref.inAppEnabled) continue;
      notifRows.push({
        userId: recipient.id,
        category: "announcement",
        title: announcement.subject,
        body: excerpt,
        href,
        dedupeKey,
      });
    }
    if (notifRows.length > 0) {
      const res = await tx.notification.createMany({
        data: notifRows,
        skipDuplicates: true,
      });
      notificationCount = res.count;
    }
  }

  let emailIds: string[] = [];
  if (needsEmail && recipients.length > 0) {
    const baseText = `${announcement.subject}\n\n${announcement.body.trim()}\n\nView all announcements: ${feedUrl}\n`;
    const baseHtml = formatSafeEmailHtml(announcement.subject, announcement.body, feedUrl);

    const emailRows: Prisma.EmailOutboxCreateManyInput[] = [];
    for (const recipient of recipients) {
      const pref = prefByUser.get(recipient.id);
      if (pref && !pref.emailEnabled) continue;
      const content = withUnsubscribeFooter({
        userId: recipient.id,
        category: "announcement",
        text: baseText,
        html: baseHtml,
      });
      emailRows.push({
        toEmail: recipient.email,
        toUserId: recipient.id,
        category: "announcement",
        kind: "BULK",
        announcementId: announcement.id,
        unsubscribeUrl: content.unsubscribeUrl,
        subject: announcement.subject,
        text: content.text,
        html: content.html,
        dedupeKey,
      });
    }

    if (emailRows.length > 0) {
      const inserted = await tx.emailOutbox.createManyAndReturn({
        select: { id: true },
        data: emailRows,
        skipDuplicates: true,
      });
      emailIds = inserted.map((row) => row.id);
    }
  }

  const updated = await tx.announcement.update({
    where: { id: announcement.id },
    data: {
      notificationDispatchedAt: announcement.notificationDispatchedAt ?? now,
      ...(announcement.sendEmail
        ? { emailDispatchedAt: announcement.emailDispatchedAt ?? now }
        : {}),
    },
  });

  return {
    ok: true as const,
    published: claim.count > 0,
    alreadyPublished: claim.count === 0,
    announcement: updated,
    notificationCount,
    emailIds,
  };
}

/**
 * Atomically publishes an announcement and dispatches deduplicated in-app notifications
 * and optional preference-checked EmailOutbox rows inside a single transaction.
 *
 * Safe under concurrent callers and worker restarts:
 * - Only one caller transitions `published: false -> true`.
 * - If a prior process crashed before stamping dispatch timestamps, remaining channels
 *   recover idempotently using stable `announcement:<id>` deduplication keys.
 */
export async function publishAnnouncement(
  db: AnnouncementPublishDb,
  announcementId: string,
  options: { now?: Date; requireDue?: boolean } = {},
): Promise<PublishAnnouncementResult> {
  return runInTx(db, (tx) => publishAnnouncementInTx(tx, announcementId, options));
}

export type PublishDueSummary = {
  checked: number;
  publishedCount: number;
  recoveredCount: number;
  notificationCount: number;
  emailIds: string[];
};

/**
 * Publishes scheduled announcements whose `scheduledAt <= now` and recovers any
 * already-published announcements whose notification/email dispatch was interrupted.
 */
export async function publishDueAnnouncements(
  db: Pick<typeof prisma, "announcement" | "user" | "notificationPreference" | "notification" | "emailOutbox" | "$transaction"> | AnnouncementPublishDb = prisma,
  now = new Date(),
  limit = 25,
): Promise<PublishDueSummary> {
  const findMany = db.announcement.findMany;
  if (!findMany) {
    throw new Error("announcement.findMany is required for publishDueAnnouncements.");
  }

  const due = await findMany({
    where: {
      kind: "FEED",
      OR: [
        { published: false, scheduledAt: { not: null, lte: now } },
        { published: true, notificationDispatchedAt: null },
        { published: true, sendEmail: true, emailDispatchedAt: null },
      ],
    },
    orderBy: [{ scheduledAt: "asc" }, { createdAt: "asc" }],
    take: limit,
    select: { id: true, published: true },
  });

  const summary: PublishDueSummary = {
    checked: due.length,
    publishedCount: 0,
    recoveredCount: 0,
    notificationCount: 0,
    emailIds: [],
  };

  for (const row of due) {
    try {
      const result = await publishAnnouncement(db as AnnouncementPublishDb, row.id, {
        now,
        requireDue: !row.published,
      });
      if (!result.ok) continue;
      if (result.published) {
        summary.publishedCount += 1;
      } else if (result.notificationCount > 0 || result.emailIds.length > 0) {
        summary.recoveredCount += 1;
      }
      summary.notificationCount += result.notificationCount;
      summary.emailIds.push(...result.emailIds);
    } catch (error) {
      console.error(`[announcements] Failed to process announcement ${row.id}`, error);
    }
  }

  return summary;
}

export type AnnouncementAudienceValue = (typeof ANNOUNCEMENT_AUDIENCES)[number];

export type AnnouncementAuthorSummary = {
  name: string;
  githubLogin: string | null;
};

export type AnnouncementWithAuthor = Announcement & {
  createdBy?: AnnouncementAuthorSummary | null;
};

export type EmailCampaignRow = Announcement & {
  createdBy: { name: string } | null;
  sentBy: { name: string } | null;
};

export type EmailCampaignsReadDb = {
  announcement: {
    findMany: (args: {
      where: { kind: AnnouncementKind };
      orderBy: { createdAt: "desc" };
      take: number;
      include: {
        createdBy: { select: { name: true } };
        sentBy: { select: { name: true } };
      };
    }) => Promise<EmailCampaignRow[]>;
  };
};

export type PublicAnnouncementItem = {
  id: string;
  title: string;
  content: string;
  audience: AnnouncementAudienceValue;
  pinned: boolean;
  publishedAt: string | null;
  createdAt: string;
  author: AnnouncementAuthorSummary | null;
};

export type AdminAnnouncementItem = PublicAnnouncementItem & {
  published: boolean;
  scheduledAt: string | null;
  sendEmail: boolean;
  notificationDispatchedAt: string | null;
  emailDispatchedAt: string | null;
  updatedAt: string;
};

export type FeedAnnouncementsReadDb = {
  announcement: {
    findMany: (args: {
      where?: Prisma.AnnouncementWhereInput;
      orderBy?: Prisma.AnnouncementOrderByWithRelationInput[];
      take?: number;
      include?: { createdBy: { select: { name: true; githubLogin: true } } };
    }) => Promise<AnnouncementWithAuthor[]>;
  };
};

export type FeedAnnouncementsAdminTx = AnnouncementPublishTx & {
  announcement: AnnouncementPublishTx["announcement"] & {
    findMany: (args: {
      where?: Prisma.AnnouncementWhereInput;
      orderBy?: Prisma.AnnouncementOrderByWithRelationInput[];
      take?: number;
      include?: { createdBy: { select: { name: true; githubLogin: true } } };
      select?: { id: true; published: true };
    }) => Promise<AnnouncementWithAuthor[]>;
    findUnique: (args: {
      where: { id: string };
      include?: { createdBy: { select: { name: true; githubLogin: true } } };
    }) => Promise<AnnouncementWithAuthor | null>;
    create: (args: {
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
      include?: { createdBy: { select: { name: true; githubLogin: true } } };
    }) => Promise<AnnouncementWithAuthor>;
    update: (args: {
      where: { id: string };
      data: Prisma.AnnouncementUpdateInput;
      include?: { createdBy: { select: { name: true; githubLogin: true } } };
    }) => Promise<AnnouncementWithAuthor>;
    delete: (args: { where: { id: string } }) => Promise<Announcement>;
  };
};

export type FeedAnnouncementsAdminDb = FeedAnnouncementsAdminTx & {
  $transaction?: <T>(
    fn: (tx: FeedAnnouncementsAdminTx) => Promise<T>,
    options?: { timeout?: number },
  ) => Promise<T>;
};

export type FeedDbError = {
  ok: false;
  status: 400 | 401 | 403 | 404 | 409;
  message: string;
  fields?: Record<string, string>;
};

export type FeedCreateData = {
  title: string;
  content: string;
  audience: AnnouncementAudienceValue;
  pinned: boolean;
  sendEmail: boolean;
  publishNow: boolean;
  scheduledAt?: Date | null;
};

export type FeedUpdateData = {
  title?: string;
  content?: string;
  audience?: AnnouncementAudienceValue;
  pinned?: boolean;
  sendEmail?: boolean;
  publishNow?: boolean;
  scheduledAt?: Date | null;
};

async function runFeedAdminTx<T>(
  db: FeedAnnouncementsAdminDb,
  fn: (tx: FeedAnnouncementsAdminTx) => Promise<T>,
): Promise<T> {
  if (typeof db.$transaction === "function") {
    return db.$transaction(fn, { timeout: 20_000 });
  }
  return fn(db);
}

export function serializePublicAnnouncement(row: AnnouncementWithAuthor): PublicAnnouncementItem {
  return {
    id: row.id,
    title: row.subject,
    content: row.body,
    audience: row.audience as AnnouncementAudienceValue,
    pinned: row.pinned,
    publishedAt: row.publishedAt ? row.publishedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    author: row.createdBy
      ? { name: row.createdBy.name, githubLogin: row.createdBy.githubLogin }
      : null,
  };
}

export function serializeAdminAnnouncement(row: AnnouncementWithAuthor): AdminAnnouncementItem {
  return {
    ...serializePublicAnnouncement(row),
    published: row.published,
    scheduledAt: row.scheduledAt ? row.scheduledAt.toISOString() : null,
    sendEmail: row.sendEmail,
    notificationDispatchedAt: row.notificationDispatchedAt
      ? row.notificationDispatchedAt.toISOString()
      : null,
    emailDispatchedAt: row.emailDispatchedAt ? row.emailDispatchedAt.toISOString() : null,
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listPublicFeedAnnouncements(
  roles: readonly string[],
  options: {
    audience?: AnnouncementAudienceValue | null;
    limit?: number;
    isAuthenticated?: boolean;
    hasMaintainerRegistration?: boolean;
  },
  db: FeedAnnouncementsReadDb = prisma,
): Promise<
  | {
      ok: true;
      announcements: PublicAnnouncementItem[];
      allowedAudiences: AnnouncementAudienceValue[];
    }
  | FeedDbError
> {
  const allowedAudiences = visibleAudiencesForRoles(roles, {
    hasMaintainerRegistration: options.hasMaintainerRegistration,
  }) as AnnouncementAudienceValue[];
  const requestedAudience = options.audience ?? null;

  if (requestedAudience && !allowedAudiences.includes(requestedAudience)) {
    return options.isAuthenticated
      ? { ok: false, status: 403, message: "You do not have access to this announcement audience." }
      : { ok: false, status: 401, message: "Sign in with an eligible role to view this audience." };
  }

  const limit = Math.min(50, Math.max(1, options.limit ?? 20));
  const where: Prisma.AnnouncementWhereInput = {
    kind: "FEED",
    published: true,
    audience: requestedAudience ?? { in: allowedAudiences },
  };

  const rows = await db.announcement.findMany({
    where,
    orderBy: [{ pinned: "desc" }, { publishedAt: "desc" }, { createdAt: "desc" }],
    take: limit,
    include: { createdBy: { select: { name: true, githubLogin: true } } },
  });

  return {
    ok: true,
    announcements: rows.map(serializePublicAnnouncement),
    allowedAudiences,
  };
}

/**
 * Lists feed announcements (`kind: "FEED"`) ordered by publish state, schedule time, and pin status.
 * Strictly excludes `EMAIL_CAMPAIGN` records.
 */
export async function listFeedAnnouncementsInDb(
  options: { status?: "draft" | "scheduled" | "published" | null; limit?: number } = {},
  db: FeedAnnouncementsReadDb = prisma,
): Promise<AdminAnnouncementItem[]> {
  const limit = Math.min(100, Math.max(1, options.limit ?? 100));
  let where: Prisma.AnnouncementWhereInput = { kind: "FEED" };
  if (options.status === "draft") where = { kind: "FEED", published: false, scheduledAt: null };
  else if (options.status === "scheduled") {
    where = { kind: "FEED", published: false, scheduledAt: { not: null } };
  } else if (options.status === "published") where = { kind: "FEED", published: true };

  const rows = await db.announcement.findMany({
    where,
    orderBy: [
      { published: "asc" },
      { scheduledAt: "asc" },
      { pinned: "desc" },
      { publishedAt: "desc" },
      { createdAt: "desc" },
    ],
    take: limit,
    include: { createdBy: { select: { name: true, githubLogin: true } } },
  });

  return rows.map(serializeAdminAnnouncement);
}

/**
 * Lists organizer email campaigns (`kind: "EMAIL_CAMPAIGN"`), excluding feed announcements.
 */
export async function listEmailCampaignsInDb(
  db: EmailCampaignsReadDb = prisma,
  limit = 100,
): Promise<EmailCampaignRow[]> {
  return db.announcement.findMany({
    where: { kind: "EMAIL_CAMPAIGN" },
    orderBy: { createdAt: "desc" },
    take: Math.min(100, Math.max(1, limit)),
    include: { createdBy: { select: { name: true } }, sentBy: { select: { name: true } } },
  });
}

export async function createFeedAnnouncementInDb(
  actorId: string,
  data: FeedCreateData,
  db: FeedAnnouncementsAdminDb = prisma as unknown as FeedAnnouncementsAdminDb,
  now = new Date(),
): Promise<
  | {
      ok: true;
      announcement: AdminAnnouncementItem;
      emailIds: string[];
      notificationCount: number;
    }
  | FeedDbError
> {
  if (data.scheduledAt && data.scheduledAt.getTime() <= now.getTime()) {
    return {
      ok: false,
      status: 400,
      message: "Scheduled time must be in the future.",
      fields: { scheduledAt: "Scheduled time must be in the future." },
    };
  }

  return runFeedAdminTx(db, async (tx) => {
    const created = await tx.announcement.create({
      data: {
        kind: "FEED",
        subject: data.title,
        body: data.content,
        audience: data.audience,
        optedInOnly: false,
        createdById: actorId,
        pinned: data.pinned,
        sendEmail: data.sendEmail,
        scheduledAt: data.publishNow ? null : (data.scheduledAt ?? null),
      },
      include: { createdBy: { select: { name: true, githubLogin: true } } },
    });

    if (!data.publishNow) {
      return {
        ok: true as const,
        announcement: serializeAdminAnnouncement(created),
        emailIds: [],
        notificationCount: 0,
      };
    }

    const published = await publishAnnouncementInTx(tx, created.id, { now });
    if (!published.ok) {
      return { ok: false as const, status: 404 as const, message: "Announcement not found." };
    }

    return {
      ok: true as const,
      announcement: serializeAdminAnnouncement({
        ...published.announcement,
        createdBy: created.createdBy ?? null,
      }),
      emailIds: published.emailIds,
      notificationCount: published.notificationCount,
    };
  });
}

export async function updateFeedAnnouncementInDb(
  id: string,
  data: FeedUpdateData,
  db: FeedAnnouncementsAdminDb = prisma as unknown as FeedAnnouncementsAdminDb,
  now = new Date(),
): Promise<
  | {
      ok: true;
      announcement: AdminAnnouncementItem;
      emailIds: string[];
      notificationCount: number;
    }
  | FeedDbError
> {
  if (!id.trim()) {
    return { ok: false, status: 400, message: "Announcement id is required." };
  }

  return runFeedAdminTx(db, async (tx) => {
    const existing = await tx.announcement.findUnique({
      where: { id },
      include: { createdBy: { select: { name: true, githubLogin: true } } },
    });
    if (!existing || existing.kind !== "FEED") {
      return { ok: false as const, status: 404 as const, message: "Announcement not found." };
    }

    // Protect already-dispatched audience/email/schedule fields from post-publish edits.
    if (existing.published) {
      if (data.publishNow) {
        return { ok: false as const, status: 409 as const, message: "Announcement is already published." };
      }
      if (
        (data.audience !== undefined && data.audience !== existing.audience) ||
        (data.sendEmail !== undefined && data.sendEmail !== existing.sendEmail) ||
        data.scheduledAt !== undefined
      ) {
        return {
          ok: false as const,
          status: 409 as const,
          message: "Published announcements cannot change audience, email blast, or schedule.",
        };
      }

      const updated = await tx.announcement.update({
        where: { id },
        data: {
          ...(data.title !== undefined ? { subject: data.title } : {}),
          ...(data.content !== undefined ? { body: data.content } : {}),
          ...(data.pinned !== undefined ? { pinned: data.pinned } : {}),
        },
        include: { createdBy: { select: { name: true, githubLogin: true } } },
      });

      return {
        ok: true as const,
        announcement: serializeAdminAnnouncement(updated),
        emailIds: [],
        notificationCount: 0,
      };
    }

    if (data.scheduledAt && data.scheduledAt.getTime() <= now.getTime()) {
      return {
        ok: false as const,
        status: 400 as const,
        message: "Scheduled time must be in the future.",
        fields: { scheduledAt: "Scheduled time must be in the future." },
      };
    }

    // Conditionally guard with `published: false` inside the same transaction so a concurrent
    // scheduled publish cannot overwrite or publish twice.
    const claim = await tx.announcement.updateMany({
      where: { id, kind: "FEED", published: false },
      data: {
        ...(data.title !== undefined ? { subject: data.title } : {}),
        ...(data.content !== undefined ? { body: data.content } : {}),
        ...(data.audience !== undefined ? { audience: data.audience } : {}),
        ...(data.pinned !== undefined ? { pinned: data.pinned } : {}),
        ...(data.sendEmail !== undefined ? { sendEmail: data.sendEmail } : {}),
        ...(data.publishNow
          ? { scheduledAt: null }
          : data.scheduledAt !== undefined
            ? { scheduledAt: data.scheduledAt }
            : {}),
      },
    });

    if (claim.count === 0) {
      const latest = await tx.announcement.findUnique({ where: { id } });
      if (!latest) {
        return { ok: false as const, status: 404 as const, message: "Announcement not found." };
      }
      return {
        ok: false as const,
        status: 409 as const,
        message: "Announcement was already published.",
      };
    }

    if (!data.publishNow) {
      const updated = await tx.announcement.findUnique({
        where: { id },
        include: { createdBy: { select: { name: true, githubLogin: true } } },
      });
      if (!updated) {
        return { ok: false as const, status: 404 as const, message: "Announcement not found." };
      }
      return {
        ok: true as const,
        announcement: serializeAdminAnnouncement(updated),
        emailIds: [],
        notificationCount: 0,
      };
    }

    const published = await publishAnnouncementInTx(tx, id, { now });
    if (!published.ok) {
      return { ok: false as const, status: 404 as const, message: "Announcement not found." };
    }

    return {
      ok: true as const,
      announcement: serializeAdminAnnouncement({
        ...published.announcement,
        createdBy: existing.createdBy ?? null,
      }),
      emailIds: published.emailIds,
      notificationCount: published.notificationCount,
    };
  });
}

export async function deleteFeedAnnouncementInDb(
  id: string,
  db: FeedAnnouncementsAdminDb = prisma as unknown as FeedAnnouncementsAdminDb,
): Promise<{ ok: true; deleted: true; id: string } | FeedDbError> {
  if (!id.trim()) {
    return { ok: false, status: 400, message: "Announcement id is required." };
  }

  const existing = await db.announcement.findUnique({ where: { id } });
  if (!existing || existing.kind !== "FEED") {
    return { ok: false, status: 404, message: "Announcement not found." };
  }

  await db.announcement.delete({ where: { id } });
  return { ok: true, deleted: true, id };
}
