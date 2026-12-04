import { prisma } from "@repo/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AUDIENCES, countRecipients } from "@/lib/emails/announcements";
import { requireAdmin } from "@/lib/dal";
import { formatDateTime } from "@/lib/format";
import { EmailFrame } from "../../action-button";
import { StatusBadge } from "../../tabs";
import { AnnouncementEditor } from "./announcement-editor";

export const metadata: Metadata = { title: "Announcement" };

export default async function AnnouncementPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const announcement = await prisma.announcement.findUnique({
    where: { id },
    include: { sentBy: { select: { name: true } } },
  });
  if (!announcement || announcement.kind !== "EMAIL_CAMPAIGN") notFound();

  if (announcement.status === "SENT") {
    const [byStatus, sample] = await Promise.all([
      prisma.emailOutbox.groupBy({ by: ["status"], where: { announcementId: id }, _count: { _all: true } }),
      prisma.emailOutbox.findFirst({ where: { announcementId: id }, select: { html: true } }),
    ]);
    const count = (status: string) => byStatus.find((row) => row.status === status)?._count._all ?? 0;
    return (
      <div className="p-8">
        <Link href="/emails/announcements" className="text-sm text-(color:--muted) hover:text-(color:--text)">
          ← Announcements
        </Link>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <StatusBadge status="SENT" />
          <h1 className="m-0 text-2xl font-semibold tracking-tight">{announcement.subject}</h1>
        </div>
        <p className="mt-2 text-(color:--muted)">
          {AUDIENCES.find((a) => a.value === announcement.audience)?.label}
          {announcement.optedInOnly ? " (opted in only)" : ""} · sent{" "}
          {announcement.sentAt ? formatDateTime(announcement.sentAt) : ""}
          {announcement.sentBy ? ` by ${announcement.sentBy.name}` : ""}
        </p>
        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Queued", announcement.recipientCount ?? 0],
            ["Delivered", count("SENT")],
            ["Waiting", count("PENDING")],
            ["Failed / cancelled", count("FAILED") + count("CANCELLED")],
          ].map(([label, value]) => (
            <div key={label} className="panel p-4">
              <dt className="text-xs text-(color:--muted)">{label}</dt>
              <dd className="m-0 mt-1 text-2xl font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="mt-4 text-sm">
          <Link href="/emails?category=announcement" className="text-(color:--ice) hover:underline">
            See the individual emails in the outbox
          </Link>
        </p>
        {sample && (
          <div className="mt-4">
            <EmailFrame html={sample.html} title="The announcement as one recipient got it" />
          </div>
        )}
      </div>
    );
  }

  const counts = Object.fromEntries(
    await Promise.all(
      AUDIENCES.flatMap((a) =>
        [true, false].map(async (optedIn) => [`${a.value}:${optedIn}`, await countRecipients(a.value, optedIn)] as const),
      ),
    ),
  );

  return (
    <div className="p-8">
      <Link href="/emails/announcements" className="text-sm text-(color:--muted) hover:text-(color:--text)">
        ← Announcements
      </Link>
      <h1 className="mt-3 mb-0 text-3xl font-semibold tracking-tight">Announcement</h1>
      <AnnouncementEditor
        id={announcement.id}
        initial={{
          subject: announcement.subject,
          body: announcement.body,
          audience: announcement.audience,
          optedInOnly: announcement.optedInOnly,
        }}
        audiences={AUDIENCES}
        counts={counts}
      />
    </div>
  );
}
