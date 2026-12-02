import { prisma } from "@repo/db";
import type { Metadata } from "next";
import Link from "next/link";
import { listAdminAnnouncements, type AnnouncementsAdminDb } from "@/lib/announcements-service";
import { requireAdmin } from "@/lib/dal";
import { AnnouncementsAdminClient } from "./announcements-admin-client";

export const metadata: Metadata = {
  title: "Announcements — Mergio admin",
};

export default async function AdminAnnouncementsPage() {
  const actor = await requireAdmin();
  const result = await listAdminAnnouncements(
    actor,
    { limit: 100 },
    prisma as unknown as AnnouncementsAdminDb,
  );
  const initialAnnouncements = result.ok ? result.announcements : [];

  return (
    <div className="w-full">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-4xl leading-tight font-semibold tracking-tight">Announcements</h1>
          <p className="mt-2 max-w-2xl text-(color:--muted)">
            Publish, schedule, pin, and email program announcements to targeted audiences.
            <Link href="/announcements" className="ml-2 text-(color:--ice) hover:underline">
              Open public feed
            </Link>
          </p>
        </div>
      </div>

      <AnnouncementsAdminClient initialAnnouncements={initialAnnouncements} />
    </div>
  );
}
