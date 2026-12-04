import { prisma } from "@repo/db";
import { publishDueAnnouncements, type PublishDueSummary } from "@repo/db/announcements";

/**
 * Publishes any scheduled announcements whose `scheduledAt <= now` and finishes any
 * interrupted notification/email dispatch idempotently.
 */
export async function processScheduledAnnouncements(
  now = new Date(),
): Promise<PublishDueSummary> {
  return publishDueAnnouncements(prisma, now);
}
