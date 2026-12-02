import { prisma, type Prisma } from "@repo/db";
import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/dal";
import { OUTBOX_STATUSES, outboxStats, type OutboxStatus } from "@/lib/emails/admin";
import { formatDateTime } from "@/lib/format";
import { EmailTabs, StatusBadge } from "./tabs";

export const metadata: Metadata = { title: "Emails" };

const PAGE_SIZE = 50;

export default async function EmailOutboxPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; q?: string; category?: string; page?: string }>;
}) {
  await requireAdmin();
  const params = await searchParams;
  const status = OUTBOX_STATUSES.find((s) => s === params.status) as OutboxStatus | undefined;
  const query = params.q?.trim() ?? "";
  const category = params.category?.trim() || undefined;
  const page = Math.min(Math.max(1, Number(params.page) || 1), 1000);

  const where: Prisma.EmailOutboxWhereInput = {
    ...(status ? { status } : {}),
    ...(category ? { category } : {}),
    ...(query
      ? { OR: [{ toEmail: { contains: query, mode: "insensitive" } }, { subject: { contains: query, mode: "insensitive" } }] }
      : {}),
  };
  const [stats, total, emails, categories] = await Promise.all([
    outboxStats(),
    prisma.emailOutbox.count({ where }),
    prisma.emailOutbox.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * PAGE_SIZE,
      take: PAGE_SIZE,
      select: {
        id: true,
        toEmail: true,
        subject: true,
        category: true,
        status: true,
        attempts: true,
        lastError: true,
        createdAt: true,
        sentAt: true,
      },
    }),
    prisma.emailOutbox.groupBy({ by: ["category"], _count: { _all: true }, orderBy: { category: "asc" } }),
  ]);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const link = (changes: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged = { status, q: query || undefined, category, ...changes };
    for (const [key, value] of Object.entries(merged)) if (value) next.set(key, value);
    const qs = next.toString();
    return `/emails${qs ? `?${qs}` : ""}`;
  };

  return (
    <div className="p-8">
      <EmailTabs
        current="Outbox"
        intro="Every email Mergio sends goes through this queue. Failed emails are retried automatically up to 5 times; unsent emails expire after 7 days."
      />

      {!stats.configured && (
        <p className="form-alert mt-6" role="alert">
          Sending is off: <code>RESEND_API_KEY</code> isn&apos;t set for the admin panel, so emails only queue up here.
          Set it here, on the web app and on the backend server to start sending.
        </p>
      )}

      <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-6">
        {[
          ["Sent (24 h)", `${stats.sentToday} / ${stats.dailyLimit}`],
          ["Waiting", stats.pending],
          ["Sending", stats.sending],
          ["Sent", stats.sent],
          ["Failed", stats.failed],
          ["Cancelled", stats.cancelled],
        ].map(([label, value]) => (
          <div key={label} className="panel p-4">
            <dt className="text-xs text-(color:--muted)">{label}</dt>
            <dd className="m-0 mt-1 text-2xl font-semibold">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <nav aria-label="Email status" className="flex flex-wrap gap-2">
          {[undefined, ...OUTBOX_STATUSES].map((s) => (
            <Link
              key={s ?? "all"}
              href={link({ status: s, page: undefined })}
              aria-current={s === status ? "page" : undefined}
              className={`rounded-full border px-3 py-1 text-sm transition-colors ${
                s === status
                  ? "border-(color:--ice) bg-(color:--ice-soft) text-(color:--text)"
                  : "border-(color:--border-strong) text-(color:--muted) hover:text-(color:--text)"
              }`}
            >
              {s ? s.charAt(0) + s.slice(1).toLowerCase() : "All"}
            </Link>
          ))}
        </nav>
        <form action="/emails" method="get" className="flex flex-wrap items-center gap-2">
          {status && <input type="hidden" name="status" value={status} />}
          <select
            name="category"
            defaultValue={category ?? ""}
            aria-label="Category"
            className="rounded-full border border-(color:--border-strong) bg-(color:--surface-2) px-3 py-1.5 text-sm text-(color:--text)"
          >
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.category} value={c.category}>
                {c.category} ({c._count._all})
              </option>
            ))}
          </select>
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Search email or subject"
            aria-label="Search emails"
            className="w-56 rounded-full border border-(color:--border-strong) bg-(color:--surface-2) px-3.5 py-1.5 text-sm text-(color:--text)"
          />
          <button type="submit" className="btn btn-ghost btn-sm">
            Filter
          </button>
        </form>
      </div>

      <section className="panel mt-6 p-6">
        {emails.length ? (
          <ul className="m-0 list-none p-0">
            {emails.map((email) => (
              <li key={email.id} className="border-b border-(color:--border) py-3 first:pt-0 last:border-b-0 last:pb-0">
                <Link href={`/emails/outbox/${email.id}`} className="group block">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={email.status} />
                    <span className="font-medium group-hover:text-(color:--ice)">{email.subject}</span>
                  </div>
                  <p className="m-0 mt-1 text-sm text-(color:--dim)">
                    {[
                      email.toEmail,
                      email.category,
                      `queued ${formatDateTime(email.createdAt)}`,
                      email.sentAt ? `sent ${formatDateTime(email.sentAt)}` : null,
                      email.attempts ? `${email.attempts} ${email.attempts === 1 ? "try" : "tries"}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {email.lastError && email.status !== "SENT" && (
                    <p className="m-0 mt-1 truncate text-xs text-[#E5484D]">{email.lastError}</p>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-(color:--muted)">No emails match.</p>
        )}
      </section>

      {pages > 1 && (
        <nav aria-label="Pages" className="mt-4 flex items-center gap-3 text-sm">
          {page > 1 && (
            <Link className="btn btn-ghost btn-sm" href={link({ page: String(page - 1) })}>
              ← Newer
            </Link>
          )}
          <span className="text-(color:--muted)">
            Page {page} of {pages} · {total} emails
          </span>
          {page < pages && (
            <Link className="btn btn-ghost btn-sm" href={link({ page: String(page + 1) })}>
              Older →
            </Link>
          )}
        </nav>
      )}
    </div>
  );
}
