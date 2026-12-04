import { prisma } from "@repo/db";
import type { Metadata } from "next";
import Link from "next/link";
import { AUDIENCES } from "@/lib/emails/announcements";
import { listEmailCampaignsInDb, listFeedAnnouncementsInDb } from "@/lib/emails/feed-announcements";
import { requireAdmin } from "@/lib/dal";
import { formatDateTime } from "@/lib/format";
import { createAnnouncementAction } from "../actions";
import { EmailTabs, StatusBadge } from "../tabs";
import { FeedAnnouncementsClient } from "./feed-announcements-client";

export const metadata: Metadata = { title: "Announcements" };

export default async function AnnouncementsPage() {
  await requireAdmin();
  const [announcements, feedAnnouncements] = await Promise.all([
    listEmailCampaignsInDb(prisma),
    listFeedAnnouncementsInDb({}, prisma),
  ]);

  return (
    <div className="p-8">
      <EmailTabs
        current="Announcements"
        intro="Publish, schedule, and pin program announcements on the public/in-app feed, or create standalone email campaigns to registered cohorts."
      />

      <section className="mt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="m-0 text-lg font-semibold tracking-tight">Feed &amp; Notification Announcements</h2>
            <p className="mt-1 mb-0 text-sm text-(color:--muted)">
              Published to <code>/announcements</code> and user notification bells, with optional pinning, scheduling, and preference-aware email blasts.
            </p>
          </div>
        </div>
        <FeedAnnouncementsClient initialAnnouncements={feedAnnouncements} />
      </section>

      <section className="mt-10 border-t border-(color:--border) pt-8">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="m-0 text-lg font-semibold tracking-tight">Email Campaigns</h2>
            <p className="mt-1 mb-0 text-sm text-(color:--muted)">
              Direct email blasts to registered cohorts. By default only people who opted in at registration receive them; everyone can unsubscribe.
            </p>
          </div>
          <form action={createAnnouncementAction}>
            <button className="btn btn-primary" type="submit">
              New email campaign
            </button>
          </form>
        </div>

        <div className="panel mt-4 p-6">
          {announcements.length ? (
            <ul className="m-0 list-none p-0">
              {announcements.map((a) => (
                <li key={a.id} className="border-b border-(color:--border) py-3 first:pt-0 last:border-b-0 last:pb-0">
                  <Link href={`/emails/announcements/${a.id}`} className="group block">
                    <div className="flex flex-wrap items-center gap-2">
                      <StatusBadge status={a.status} />
                      <span className="font-medium group-hover:text-(color:--ice)">{a.subject || "(no subject yet)"}</span>
                    </div>
                    <p className="m-0 mt-1 text-sm text-(color:--dim)">
                      {[
                        AUDIENCES.find((x) => x.value === a.audience)?.label,
                        a.status === "SENT"
                          ? `sent ${a.sentAt ? formatDateTime(a.sentAt) : ""} to ${a.recipientCount ?? 0} people${a.sentBy ? ` by ${a.sentBy.name}` : ""}`
                          : `draft by ${a.createdBy?.name ?? "—"}, ${formatDateTime(a.updatedAt)}`,
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="m-0 text-(color:--muted)">No email campaigns yet.</p>
          )}
        </div>
      </section>
    </div>
  );
}
