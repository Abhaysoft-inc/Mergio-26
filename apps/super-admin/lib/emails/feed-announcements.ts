import {
  createFeedAnnouncementInDb,
  deleteFeedAnnouncementInDb,
  listEmailCampaignsInDb,
  listFeedAnnouncementsInDb,
  updateFeedAnnouncementInDb,
  type AdminAnnouncementItem,
  type FeedAnnouncementsAdminDb,
  type FeedDbError,
} from "@repo/db/announcements";
import {
  createFeedAnnouncementSchema,
  fieldErrorsFromZod,
  updateFeedAnnouncementSchema,
} from "./feed-announcements-schema";

export { listEmailCampaignsInDb, listFeedAnnouncementsInDb };
export type { AdminAnnouncementItem, FeedAnnouncementsAdminDb };

export type FeedActor = {
  id: string;
  isAdmin?: boolean;
};

export async function createSuperAdminFeedAnnouncement(
  actor: FeedActor | null | undefined,
  rawBody: unknown,
  db: FeedAnnouncementsAdminDb,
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
  if (!actor) return { ok: false, status: 401, message: "Sign in first." };
  if (actor.isAdmin === false) {
    return { ok: false, status: 403, message: "You don't have permission to do this." };
  }

  const parsed = createFeedAnnouncementSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fields = fieldErrorsFromZod(parsed.error);
    return {
      ok: false,
      status: 400,
      message: Object.values(fields)[0] ?? "Invalid announcement input.",
      fields,
    };
  }

  return createFeedAnnouncementInDb(actor.id, parsed.data, db, now);
}

export async function updateSuperAdminFeedAnnouncement(
  actor: FeedActor | null | undefined,
  id: string,
  rawBody: unknown,
  db: FeedAnnouncementsAdminDb,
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
  if (!actor) return { ok: false, status: 401, message: "Sign in first." };
  if (actor.isAdmin === false) {
    return { ok: false, status: 403, message: "You don't have permission to do this." };
  }

  const parsed = updateFeedAnnouncementSchema.safeParse(rawBody);
  if (!parsed.success) {
    const fields = fieldErrorsFromZod(parsed.error);
    return {
      ok: false,
      status: 400,
      message: Object.values(fields)[0] ?? "Invalid announcement update.",
      fields,
    };
  }

  return updateFeedAnnouncementInDb(id, parsed.data, db, now);
}

export async function deleteSuperAdminFeedAnnouncement(
  actor: FeedActor | null | undefined,
  id: string,
  db: FeedAnnouncementsAdminDb,
): Promise<{ ok: true; deleted: true; id: string } | FeedDbError> {
  if (!actor) return { ok: false, status: 401, message: "Sign in first." };
  if (actor.isAdmin === false) {
    return { ok: false, status: 403, message: "You don't have permission to do this." };
  }

  return deleteFeedAnnouncementInDb(id, db);
}
