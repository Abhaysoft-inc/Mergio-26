import { z } from "zod";
import {
  NOTIFICATION_CATEGORIES,
  isNotificationCategory,
  notificationCategoryInfo,
  type NotificationCategory,
  type NotificationCategoryMeta,
} from "@repo/db/notification-categories";

export {
  NOTIFICATION_CATEGORIES,
  isNotificationCategory,
  notificationCategoryInfo,
  type NotificationCategory,
  type NotificationCategoryMeta,
};

export type NotificationItem = {
  id: string;
  category: string;
  title: string;
  body: string;
  href: string | null;
  readAt: string | null;
  createdAt: string;
};

// Cross-component browser event keeping NotificationBell and NotificationsClient in sync
// whenever either surface marks one or all notifications as read.
export const NOTIFICATIONS_UPDATED_EVENT = "mergio:notifications-updated";

export type NotificationsUpdatedDetail = {
  unreadCount?: number;
  markedId?: string;
  markedAll?: boolean;
};

export function dispatchNotificationsUpdated(detail: NotificationsUpdatedDetail): void {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent<NotificationsUpdatedDetail>(NOTIFICATIONS_UPDATED_EVENT, { detail }),
  );
}

export async function markNotificationReadRequest(
  ids: string[],
  fetchFn: typeof fetch = fetch,
): Promise<{ updatedCount: number; unreadCount: number }> {
  const response = await fetchFn("/api/v1/notifications/read", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
    keepalive: true,
  });
  if (!response.ok) {
    throw new Error("Couldn't mark notification as read.");
  }
  return (await response.json()) as { updatedCount: number; unreadCount: number };
}

export async function markAllNotificationsReadRequest(
  fetchFn: typeof fetch = fetch,
): Promise<{ updatedCount: number; unreadCount: number }> {
  const response = await fetchFn("/api/v1/notifications/read", {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ all: true }),
  });
  if (!response.ok) {
    throw new Error("Couldn't mark notifications as read.");
  }
  return (await response.json()) as { updatedCount: number; unreadCount: number };
}

/** Defense-in-depth relative-path check mirroring server-side href sanitization before navigation. */
export function safeNotificationHref(href: string | null | undefined): string | null {
  if (typeof href !== "string") return null;
  const trimmed = href.trim();
  if (!trimmed || !trimmed.startsWith("/") || trimmed.startsWith("//") || /[\r\n\0]/.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export type NotificationPreferenceItem = NotificationCategoryMeta & {
  inAppEnabled: boolean;
  emailEnabled: boolean;
};

const categorySchema = z.string().refine(isNotificationCategory, {
  message: "Unknown notification category.",
});

export const markReadSchema = z.union([
  z.object({ all: z.literal(true) }),
  z.object({
    ids: z
      .array(z.string().trim().min(1))
      .min(1, "Provide at least one notification id.")
      .max(100, "Mark at most 100 notifications at a time."),
  }),
]);

export type MarkReadInput = z.infer<typeof markReadSchema>;

const singlePreferencePatchSchema = z
  .object({
    category: categorySchema,
    inAppEnabled: z.boolean().optional(),
    emailEnabled: z.boolean().optional(),
  })
  .refine(
    (item) => item.inAppEnabled !== undefined || item.emailEnabled !== undefined,
    { message: "Specify inAppEnabled or emailEnabled." },
  );

export const preferencePatchBodySchema = z.union([
  z.object({
    preferences: z
      .array(singlePreferencePatchSchema)
      .min(1, "Provide at least one preference update.")
      .max(NOTIFICATION_CATEGORIES.length),
  }),
  singlePreferencePatchSchema,
]);

export type ParsedPreferencePatch = {
  category: NotificationCategory;
  inAppEnabled?: boolean;
  emailEnabled?: boolean;
};

export function parsePreferencePatchBody(
  body: unknown,
): { ok: true; patches: ParsedPreferencePatch[] } | { ok: false; message: string } {
  const parsed = preferencePatchBodySchema.safeParse(body);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Invalid notification preferences payload.",
    };
  }
  const items = "preferences" in parsed.data ? parsed.data.preferences : [parsed.data];
  const patches: ParsedPreferencePatch[] = [];
  for (const item of items) {
    const category = item.category as NotificationCategory;
    const meta = notificationCategoryInfo(category);
    if (!meta) {
      return { ok: false, message: "Unknown notification category." };
    }
    if (item.inAppEnabled === true && !meta.supportsInApp) {
      return {
        ok: false,
        message: `${meta.label} does not support in-app notifications.`,
      };
    }
    if (item.emailEnabled === true && !meta.supportsEmail) {
      return {
        ok: false,
        message: `${meta.label} does not support email notifications.`,
      };
    }
    patches.push({
      category,
      ...(item.inAppEnabled !== undefined ? { inAppEnabled: item.inAppEnabled } : {}),
      ...(item.emailEnabled !== undefined ? { emailEnabled: item.emailEnabled } : {}),
    });
  }
  return { ok: true, patches };
}
