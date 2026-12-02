import type {
  Announcement,
  AnnouncementAudience,
  AnnouncementKind,
  Prisma,
  PrismaClient,
} from "@repo/db";
import {
  publishAnnouncementInTx,
  visibleAudiencesForRoles,
  type AnnouncementPublishTx,
} from "@repo/db/announcements";
import {
  createAnnouncementSchema,
  fieldErrorsFromZod,
  updateAnnouncementSchema,
  type AdminAnnouncementItem,
  type AnnouncementAudienceValue,
  type PublicAnnouncementItem,
} from "./announcements-schema";
import { isOrganizer, type PlatformRole } from "./roles";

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

export type AnnouncementsReadDb = Pick<PrismaClient, "announcement">;

export type AnnouncementsAdminTx = AnnouncementPublishTx & {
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

export type AnnouncementsAdminDb = AnnouncementsAdminTx & {
  $transaction?: <T>(
    fn: (tx: AnnouncementsAdminTx) => Promise<T>,
    options?: { timeout?: number },
  ) => Promise<T>;
};

async function runAdminTx<T>(
  db: AnnouncementsAdminDb,
  fn: (tx: AnnouncementsAdminTx) => Promise<T>,
): Promise<T> {
  if (typeof db.$transaction === "function") {
    return db.$transaction(fn, { timeout: 20_000 });
  }
  return fn(db);
}

export type ServiceError = {
  ok: false;
  status: 400 | 401 | 403 | 404 | 409;
  message: string;
  fields?: Record<string, string>;
};

export type ActorLike = {
  id: string;
  staffRole?: unknown;
  isAdmin?: unknown;
  isSuperAdmin?: unknown;
} | null | undefined;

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

export async function listPublicAnnouncements(
  roles: readonly PlatformRole[],
  options: {
    audience?: AnnouncementAudienceValue | null;
    limit?: number;
    isAuthenticated?: boolean;
    hasMaintainerRegistration?: boolean;
  },
  db: AnnouncementsReadDb,
): Promise<
  | {
      ok: true;
      announcements: PublicAnnouncementItem[];
      allowedAudiences: AnnouncementAudienceValue[];
    }
  | ServiceError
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

  const rows = (await db.announcement.findMany({
    where,
    orderBy: [{ pinned: "desc" }, { publishedAt: "desc" }, { createdAt: "desc" }],
    take: limit,
    include: { createdBy: { select: { name: true, githubLogin: true } } },
  })) as AnnouncementWithAuthor[];

  return {
    ok: true,
    announcements: rows.map(serializePublicAnnouncement),
    allowedAudiences,
  };
}

export async function listAdminAnnouncements(
  actor: ActorLike,
  options: { status?: "draft" | "scheduled" | "published" | null; limit?: number },
  db: AnnouncementsAdminDb,
): Promise<{ ok: true; announcements: AdminAnnouncementItem[] } | ServiceError> {
  if (!actor) return { ok: false, status: 401, message: "Sign in first." };
  if (!isOrganizer(actor)) {
    return { ok: false, status: 403, message: "You don't have permission to do this." };
  }

  const limit = Math.min(100, Math.max(1, options.limit ?? 100));
  // Feed announcements (`kind: "FEED"`) stay strictly isolated from email campaigns
  // (`kind: "EMAIL_CAMPAIGN"`) managed in the admin panel (`/emails/announcements`).
  let where: Prisma.AnnouncementWhereInput = { kind: "FEED" };
  if (options.status === "draft") where = { kind: "FEED", published: false, scheduledAt: null };
  else if (options.status === "scheduled") where = { kind: "FEED", published: false, scheduledAt: { not: null } };
  else if (options.status === "published") where = { kind: "FEED", published: true };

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

  return {
    ok: true,
    announcements: rows.map(serializeAdminAnnouncement),
  };
}

/**
 * Lists organizer email campaigns (`kind: "EMAIL_CAMPAIGN"`), excluding
 * public/in-app feed announcements (`kind: "FEED"`).
 */
export async function listEmailCampaigns(
  db: EmailCampaignsReadDb,
  limit = 100,
): Promise<EmailCampaignRow[]> {
  return db.announcement.findMany({
    where: { kind: "EMAIL_CAMPAIGN" },
    orderBy: { createdAt: "desc" },
    take: Math.min(100, Math.max(1, limit)),
    include: { createdBy: { select: { name: true } }, sentBy: { select: { name: true } } },
  });
}

export async function createAdminAnnouncement(
  actor: ActorLike,
  rawBody: unknown,
  db: AnnouncementsAdminDb,
  now = new Date(),
): Promise<
  | {
      ok: true;
      announcement: AdminAnnouncementItem;
      emailIds: string[];
      notificationCount: number;
    }
  | ServiceError
> {
  if (!actor) return { ok: false, status: 401, message: "Sign in first." };
  if (!isOrganizer(actor)) {
    return { ok: false, status: 403, message: "You don't have permission to do this." };
  }

  const parsed = createAnnouncementSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fields = fieldErrorsFromZod(parsed.error);
    return {
      ok: false,
      status: 400,
      message: Object.values(fields)[0] ?? "Invalid announcement input.",
      fields,
    };
  }

  const data = parsed.data;
  if (data.scheduledAt && data.scheduledAt.getTime() <= now.getTime()) {
    return {
      ok: false,
      status: 400,
      message: "Scheduled time must be in the future.",
      fields: { scheduledAt: "Scheduled time must be in the future." },
    };
  }

  return runAdminTx(db, async (tx) => {
    const created = await tx.announcement.create({
      data: {
        kind: "FEED",
        subject: data.title,
        body: data.content,
        audience: data.audience,
        optedInOnly: false,
        createdById: actor.id,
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

    const hydrated: AnnouncementWithAuthor = {
      ...published.announcement,
      createdBy: created.createdBy ?? null,
    };

    return {
      ok: true as const,
      announcement: serializeAdminAnnouncement(hydrated),
      emailIds: published.emailIds,
      notificationCount: published.notificationCount,
    };
  });
}

export async function updateAdminAnnouncement(
  actor: ActorLike,
  id: string,
  rawBody: unknown,
  db: AnnouncementsAdminDb,
  now = new Date(),
): Promise<
  | {
      ok: true;
      announcement: AdminAnnouncementItem;
      emailIds: string[];
      notificationCount: number;
    }
  | ServiceError
> {
  if (!actor) return { ok: false, status: 401, message: "Sign in first." };
  if (!isOrganizer(actor)) {
    return { ok: false, status: 403, message: "You don't have permission to do this." };
  }
  if (!id.trim()) {
    return { ok: false, status: 400, message: "Announcement id is required." };
  }

  const parsed = updateAnnouncementSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fields = fieldErrorsFromZod(parsed.error);
    return {
      ok: false,
      status: 400,
      message: Object.values(fields)[0] ?? "Invalid announcement update.",
      fields,
    };
  }

  const data = parsed.data;

  return runAdminTx(db, async (tx) => {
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
    // scheduled publish cannot be partially overwritten or published twice.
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

    const hydrated: AnnouncementWithAuthor = {
      ...published.announcement,
      createdBy: existing.createdBy ?? null,
    };

    return {
      ok: true as const,
      announcement: serializeAdminAnnouncement(hydrated),
      emailIds: published.emailIds,
      notificationCount: published.notificationCount,
    };
  });
}

export async function deleteAdminAnnouncement(
  actor: ActorLike,
  id: string,
  db: AnnouncementsAdminDb,
): Promise<{ ok: true; deleted: true; id: string } | ServiceError> {
  if (!actor) return { ok: false, status: 401, message: "Sign in first." };
  if (!isOrganizer(actor)) {
    return { ok: false, status: 403, message: "You don't have permission to do this." };
  }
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
