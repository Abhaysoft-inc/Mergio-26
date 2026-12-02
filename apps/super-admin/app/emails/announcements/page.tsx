import { prisma } from "@repo/db";
import type { Metadata } from "next";
import Link from "next/link";
import { AUDIENCES } from "@/lib/emails/announcements";
import { requireAdmin } from "@/lib/dal";
import { formatDateTime } from "@/lib/format";
import { createAnnouncementAction } from "../actions";
import { EmailTabs, StatusBadge } from "../tabs";

export const metadata: Metadata = { title: "Announcements" };

export default async function AnnouncementsPage() {
  await requireAdmin();
  // Exclude public/in-app feed announcements (`kind: "FEED"`) managed on the web app.
  const announcements = await prisma.announcement.findMany({
    where: { kind: "EMAIL_CAMPAIGN" },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: { createdBy: { select: { name: true } }, sentBy: { select: { name: true } } },
  });

  return (
    <div className="p-8">
      <EmailTabs
        current="Announcements"
        intro="Email everyone, or only contributors, maintainers or mentors. By default only people who agreed to updates at registration get it; everyone can unsubscribe."
      />
      <form action={createAnnouncementAction} className="mt-6">
        <button className="btn btn-primary" type="submit">
          New announcement
        </button>
      </form>
      <section className="panel mt-6 p-6">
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
          <p className="m-0 text-(color:--muted)">No announcements yet.</p>
        )}
      </section>
    </div>
  );
}
