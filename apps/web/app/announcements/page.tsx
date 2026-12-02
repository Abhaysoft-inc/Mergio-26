import { prisma } from "@repo/db";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/app/ui";
import { Markdown } from "@/components/projects/markdown";
import { AUDIENCE_LABELS, type PublicAnnouncementItem } from "@/lib/announcements-schema";
import { listPublicAnnouncements } from "@/lib/announcements-service";
import { getRoles, getSession, getUserRegistrations } from "@/lib/dal";
import { formatDateTime } from "@/lib/format";
import { isOrganizer } from "@/lib/roles";

export const metadata: Metadata = {
  title: "Announcements — Mergio",
  description: "Official program updates and announcements from Mergio organizers.",
};

function AnnouncementCard({
  item,
  featured,
}: {
  item: PublicAnnouncementItem;
  featured?: boolean;
}) {
  const publishedDate = item.publishedAt ? new Date(item.publishedAt) : new Date(item.createdAt);
  return (
    <article
      id={item.id}
      className={`panel p-6 sm:p-7 ${featured ? "panel-featured" : ""}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {item.pinned && (
            <span className="rounded-full bg-(color:--ice-soft) px-2.5 py-0.5 font-mono text-[11px] font-medium tracking-wider text-(color:--ice) uppercase">
              Pinned
            </span>
          )}
          <span className="rounded-full border border-(color:--border-strong) px-2.5 py-0.5 font-mono text-[11px] tracking-wider text-(color:--muted) uppercase">
            {AUDIENCE_LABELS[item.audience]}
          </span>
        </div>
        <span className="text-xs text-(color:--dim)">
          {formatDateTime(publishedDate)}
          {item.author && ` · ${item.author.githubLogin ? `@${item.author.githubLogin}` : item.author.name}`}
        </span>
      </div>

      <h2 className="mt-3 text-xl font-semibold tracking-tight sm:text-2xl">{item.title}</h2>
      <div className="mt-3 text-sm leading-relaxed text-(color:--muted)">
        <Markdown>{item.content}</Markdown>
      </div>
    </article>
  );
}

export default async function AnnouncementsPage() {
  const [session, roles] = await Promise.all([getSession(), getRoles()]);
  const registrations = session ? await getUserRegistrations(session.user.id) : [];
  const hasMaintainerRegistration = registrations.some(
    (registration) => registration.role === "MAINTAINER" && registration.status !== "REJECTED",
  );
  const result = await listPublicAnnouncements(
    roles,
    { limit: 50, isAuthenticated: Boolean(session), hasMaintainerRegistration },
    prisma,
  );
  const announcements = result.ok ? result.announcements : [];
  const pinned = announcements.filter((item) => item.pinned);
  const recent = announcements.filter((item) => !item.pinned);
  const organizer = session ? isOrganizer(session.user) : false;

  return (
    <div className="w-full">
      <PageHeader
        title="Announcements"
        description="Program updates, schedule notices, and role-specific briefings from the organizers."
        actions={
          organizer ? (
            <Link href="/admin/announcements" className="btn btn-ghost btn-sm">
              Manage announcements
            </Link>
          ) : undefined
        }
      />

      {announcements.length === 0 ? (
        <section className="panel">
          <EmptyState animal="owl" title="No announcements yet">
            No announcements have been published for your account yet.
          </EmptyState>
        </section>
      ) : (
        <div className="flex flex-col gap-8">
          {pinned.length > 0 && (
            <section aria-labelledby="pinned-heading" className="flex flex-col gap-3">
              <h2
                id="pinned-heading"
                className="font-mono text-xs font-medium tracking-widest text-(color:--ice) uppercase"
              >
                Pinned
              </h2>
              <div className="flex flex-col gap-4">
                {pinned.map((item) => (
                  <AnnouncementCard key={item.id} item={item} featured />
                ))}
              </div>
            </section>
          )}

          {recent.length > 0 && (
            <section aria-labelledby="recent-heading" className="flex flex-col gap-3">
              {pinned.length > 0 && (
                <h2
                  id="recent-heading"
                  className="font-mono text-xs font-medium tracking-widest text-(color:--muted) uppercase"
                >
                  Recent
                </h2>
              )}
              <div className="flex flex-col gap-4">
                {recent.map((item) => (
                  <AnnouncementCard key={item.id} item={item} />
                ))}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
