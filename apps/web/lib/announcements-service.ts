import type { PrismaClient } from "@repo/db";
import {
  listPublicFeedAnnouncements,
  type FeedAnnouncementsReadDb,
  type FeedDbError,
} from "@repo/db/announcements";
import type {
  AnnouncementAudienceValue,
  PublicAnnouncementItem,
} from "./announcements-schema";
import type { PlatformRole } from "./roles";

export type AnnouncementsReadDb = Pick<PrismaClient, "announcement"> | FeedAnnouncementsReadDb;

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
  | FeedDbError
> {
  return listPublicFeedAnnouncements(
    roles,
    options,
    db as unknown as FeedAnnouncementsReadDb,
  );
}
