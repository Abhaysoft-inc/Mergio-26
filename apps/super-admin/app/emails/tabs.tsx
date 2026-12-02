import Link from "next/link";

const TABS = [
  { href: "/emails", label: "Outbox" },
  { href: "/emails/templates", label: "Templates" },
  { href: "/emails/announcements", label: "Announcements" },
  { href: "/emails/invitations", label: "Invitations" },
] as const;

/**
 * The section's header: title, intro and the four tabs. A <div>, not <header>: the landing page's
 * CSS styles every <header> as the fixed site bar.
 */
export function EmailTabs({ current, intro }: { current: (typeof TABS)[number]["label"]; intro: string }) {
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Emails</h1>
      <p className="mt-2 max-w-2xl text-(color:--muted)">{intro}</p>
      <nav aria-label="Email sections" className="mt-6 flex flex-wrap gap-2">
        {TABS.map((tab) => (
          <Link
            key={tab.href}
            href={tab.href}
            aria-current={tab.label === current ? "page" : undefined}
            className={`rounded-full border px-3 py-1 text-sm transition-colors ${
              tab.label === current
                ? "border-(color:--ice) bg-(color:--ice-soft) text-(color:--text)"
                : "border-(color:--border-strong) text-(color:--muted) hover:text-(color:--text)"
            }`}
          >
            {tab.label}
          </Link>
        ))}
      </nav>
    </div>
  );
}

const BADGE: Record<string, string> = {
  PENDING: "border-(color:--gold) text-(color:--gold)",
  SENDING: "border-(color:--ice) text-(color:--ice)",
  SENT: "border-(color:--green) text-(color:--green)",
  FAILED: "border-[#E5484D]/60 text-[#E5484D]",
  CANCELLED: "border-(color:--border-strong) text-(color:--dim)",
  DRAFT: "border-(color:--gold) text-(color:--gold)",
  INVITED: "border-(color:--gold) text-(color:--gold)",
  REGISTERED: "border-(color:--ice) text-(color:--ice)",
  SUBMITTED: "border-(color:--ice) text-(color:--ice)",
  APPROVED: "border-(color:--green) text-(color:--green)",
  REVOKED: "border-(color:--border-strong) text-(color:--dim)",
};

export function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`rounded-full border px-2 py-0.5 font-mono text-[11px] uppercase ${BADGE[status] ?? "border-(color:--border-strong) text-(color:--muted)"}`}
    >
      {status.toLowerCase()}
    </span>
  );
}
