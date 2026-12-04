import { prisma } from "@repo/db";
import { getNotificationPreferences } from "@repo/db/notifications";
import type { Metadata } from "next";
import { PageHeader } from "@/components/app/ui";
import { requireUser } from "@/lib/dal";
import { listUserNotifications } from "@/lib/notifications-service";
import { NotificationsClient } from "./notifications-client";

export const metadata: Metadata = {
  title: "Notifications — Mergio",
};

export default async function NotificationsPage() {
  const user = await requireUser("/notifications");
  const [initial, preferences] = await Promise.all([
    listUserNotifications(user.id, { limit: 20 }, prisma),
    getNotificationPreferences(user.id, prisma),
  ]);

  return (
    <>
      <PageHeader
        title="Notifications"
        description="Stay updated on your pull requests, badges, projects, and mute categories you don't want alerts for."
      />

      <NotificationsClient
        initialNotifications={initial.notifications}
        initialUnreadCount={initial.unreadCount}
        initialNextCursor={initial.nextCursor}
        initialPreferences={preferences}
      />
    </>
  );
}
