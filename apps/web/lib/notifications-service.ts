import type { Notification, PrismaClient } from "@repo/db";
import type { MarkReadInput, NotificationItem } from "./notifications";

export type NotificationsDb = Pick<PrismaClient, "notification">;

export type ListNotificationsResult = {
  notifications: NotificationItem[];
  unreadCount: number;
  nextCursor: string | null;
};

export function serializeNotification(row: Notification): NotificationItem {
  return {
    id: row.id,
    category: row.category,
    title: row.title,
    body: row.body,
    href: row.href,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

/** Lists notifications belonging strictly to `userId`, newest first, with cursor pagination. */
export async function listUserNotifications(
  userId: string,
  options: { unreadOnly?: boolean; cursor?: string | null; limit?: number },
  db: NotificationsDb,
): Promise<ListNotificationsResult> {
  const limit = Math.min(50, Math.max(1, options.limit ?? 20));
  const where = {
    userId,
    ...(options.unreadOnly ? { readAt: null } : {}),
  };

  const [rows, unreadCount] = await Promise.all([
    db.notification.findMany({
      where,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: limit + 1,
      ...(options.cursor ? { cursor: { id: options.cursor }, skip: 1 } : {}),
    }),
    db.notification.count({ where: { userId, readAt: null } }),
  ]);

  const hasMore = rows.length > limit;
  const page = hasMore ? rows.slice(0, limit) : rows;
  const nextCursor = hasMore ? page[page.length - 1]!.id : null;

  return {
    notifications: page.map(serializeNotification),
    unreadCount,
    nextCursor,
  };
}

/**
 * Marks one or all of `userId`'s unread notifications as read.
 * The `userId` filter ensures callers cannot mutate another user's notifications.
 */
export async function markNotificationsRead(
  userId: string,
  input: MarkReadInput,
  db: NotificationsDb,
  now = new Date(),
): Promise<{ updatedCount: number; unreadCount: number }> {
  const { count } = await db.notification.updateMany({
    where: {
      userId,
      readAt: null,
      ...("ids" in input ? { id: { in: input.ids } } : {}),
    },
    data: { readAt: now },
  });

  const unreadCount = await db.notification.count({
    where: { userId, readAt: null },
  });

  return { updatedCount: count, unreadCount };
}

export async function getUnreadNotificationCount(
  userId: string,
  db: NotificationsDb,
): Promise<number> {
  return db.notification.count({ where: { userId, readAt: null } });
}
