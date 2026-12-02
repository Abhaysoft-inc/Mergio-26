import { prisma } from "@repo/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/dal";
import { formatDateTime } from "@/lib/format";
import { ActionButton, EmailFrame } from "../../action-button";
import { cancelEmailAction, retryEmailAction } from "../../actions";
import { StatusBadge } from "../../tabs";

export const metadata: Metadata = { title: "Email" };

export default async function OutboxEmailPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const email = await prisma.emailOutbox.findUnique({
    where: { id },
    include: {
      announcement: { select: { id: true, subject: true, kind: true } },
      invitation: { select: { id: true, email: true } },
    },
  });
  if (!email) notFound();

  const webBaseUrl = (process.env.NEXT_PUBLIC_WEB_URL || "").replace(/\/$/, "");
  const facts: [string, React.ReactNode][] = [
    ["To", email.toEmail],
    ["Category", email.category],
    ["Template", email.templateKey ?? "—"],
    ["Kind", email.kind === "BULK" ? "Bulk (has unsubscribe link)" : "Transactional"],
    ["Queued", formatDateTime(email.createdAt)],
    ["Sent", email.sentAt ? formatDateTime(email.sentAt) : "—"],
    ["Tries", String(email.attempts)],
    ...(email.status === "PENDING" ? ([["Next try", formatDateTime(email.nextAttemptAt)]] as [string, string][]) : []),
    ...(email.announcement
      ? ([[
          "Announcement",
          email.announcement.kind === "FEED" ? (
            webBaseUrl ? (
              <a
                key="a"
                href={`${webBaseUrl}/admin/announcements#${email.announcement.id}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-(color:--ice) hover:underline"
              >
                {email.announcement.subject}
              </a>
            ) : (
              <span key="a">{email.announcement.subject}</span>
            )
          ) : (
            <Link key="a" href={`/emails/announcements/${email.announcement.id}`} className="text-(color:--ice) hover:underline">
              {email.announcement.subject}
            </Link>
          ),
        ]] as [string, React.ReactNode][])
      : []),
  ];

  return (
    <div className="p-8">
      <Link href="/emails" className="text-sm text-(color:--muted) hover:text-(color:--text)">
        ← Outbox
      </Link>
      <div className="mt-3 flex flex-wrap items-center gap-3">
        <StatusBadge status={email.status} />
        <h1 className="m-0 text-2xl font-semibold tracking-tight">{email.subject}</h1>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {email.status !== "SENT" && email.status !== "SENDING" && (
          <ActionButton action={retryEmailAction.bind(null, email.id)} label={email.status === "PENDING" ? "Send now" : "Retry"} variant="primary" />
        )}
        {email.status === "PENDING" && (
          <ActionButton action={cancelEmailAction.bind(null, email.id)} label="Cancel" variant="danger" confirm="Cancel this email? It won't be sent." />
        )}
      </div>

      {email.lastError && email.status !== "SENT" && (
        <p className="form-alert mt-4" role="alert">
          {email.lastError}
        </p>
      )}

      <div className="mt-6 grid gap-6 lg:grid-cols-[280px_1fr]">
        <dl className="panel m-0 p-5 text-sm">
          {facts.map(([label, value]) => (
            <div key={label} className="mb-3 last:mb-0">
              <dt className="text-xs text-(color:--muted)">{label}</dt>
              <dd className="m-0 mt-0.5 break-words">{value}</dd>
            </div>
          ))}
        </dl>
        <div>
          <EmailFrame html={email.html} title={`Email to ${email.toEmail}`} />
          <details className="mt-4">
            <summary className="cursor-pointer text-sm text-(color:--muted)">Plain-text version</summary>
            <pre className="panel mt-2 overflow-x-auto p-4 text-xs whitespace-pre-wrap">{email.text}</pre>
          </details>
        </div>
      </div>
    </div>
  );
}
