import { prisma, type InvitationStatus } from "@repo/db";
import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/dal";
import { formatDate } from "@/lib/format";
import { ActionButton } from "../action-button";
import { remindInvitationAction, revokeInvitationAction } from "../actions";
import { EmailTabs, StatusBadge } from "../tabs";
import { InviteForm } from "./invite-form";

export const metadata: Metadata = { title: "Maintainer invitations — Mergio" };

const STATUSES: { value: InvitationStatus; label: string }[] = [
  { value: "INVITED", label: "Invited" },
  { value: "REGISTERED", label: "Registered" },
  { value: "SUBMITTED", label: "Submitted" },
  { value: "APPROVED", label: "Approved" },
  { value: "REVOKED", label: "Revoked" },
];

export default async function InvitationsPage({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  await requireAdmin();
  const { status: statusParam } = await searchParams;
  const status = STATUSES.find((s) => s.value === statusParam)?.value;

  const [counts, invitations] = await Promise.all([
    prisma.maintainerInvitation.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.maintainerInvitation.findMany({
      where: status ? { status } : {},
      orderBy: { createdAt: "desc" },
      take: 300,
      include: {
        invitedBy: { select: { name: true } },
        user: { select: { githubLogin: true } },
        project: { select: { name: true, slug: true } },
      },
    }),
  ]);
  const count = (s: InvitationStatus) => counts.find((row) => row.status === s)?._count._all ?? 0;
  const total = counts.reduce((sum, row) => sum + row._count._all, 0);

  return (
    <div className="w-full">
      <EmailTabs
        current="Invitations"
        intro="Invite open-source maintainers to bring their projects. Each person gets a personal link to register as a maintainer; you can follow them here until their project is approved."
      />

      <section className="panel mt-6 p-6">
        <h2 className="m-0 text-lg font-semibold">Invite maintainers</h2>
        <InviteForm />
      </section>

      <nav aria-label="Invitation status" className="mt-6 flex flex-wrap gap-2">
        {[{ value: undefined, label: "All", n: total }, ...STATUSES.map((s) => ({ ...s, n: count(s.value) }))].map((s) => (
          <Link
            key={s.label}
            href={s.value ? `/admin/emails/invitations?status=${s.value}` : "/admin/emails/invitations"}
            aria-current={s.value === status ? "page" : undefined}
            className={`rounded-full border px-3 py-1 text-sm transition-colors ${
              s.value === status
                ? "border-(color:--ice) bg-(color:--ice-soft) text-(color:--text)"
                : "border-(color:--border-strong) text-(color:--muted) hover:text-(color:--text)"
            }`}
          >
            {s.label} · {s.n}
          </Link>
        ))}
      </nav>

      <section className="panel mt-4 p-6">
        {invitations.length ? (
          <ul className="m-0 list-none p-0">
            {invitations.map((inv) => (
              <li
                key={inv.id}
                className="flex flex-wrap items-start justify-between gap-3 border-b border-(color:--border) py-3 first:pt-0 last:border-b-0 last:pb-0"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <StatusBadge status={inv.status} />
                    <span className="font-medium">{inv.name ? `${inv.name} · ` : ""}{inv.email}</span>
                    {inv.user?.githubLogin && <span className="font-mono text-sm text-(color:--muted)">@{inv.user.githubLogin}</span>}
                  </div>
                  <p className="m-0 mt-1 text-sm text-(color:--dim)">
                    {[
                      inv.repoUrl,
                      inv.project ? `project: ${inv.project.name}` : null,
                      `invited ${formatDate(inv.createdAt)}${inv.invitedBy ? ` by ${inv.invitedBy.name}` : ""}`,
                      inv.sentCount > 1 ? `${inv.sentCount} emails, last ${formatDate(inv.lastSentAt)}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  {inv.project && (
                    <Link href={`/projects/${inv.project.slug}`} className="text-sm text-(color:--ice) hover:underline">
                      View project
                    </Link>
                  )}
                </div>
                {inv.status === "INVITED" && (
                  <div className="flex flex-wrap gap-2">
                    <ActionButton action={remindInvitationAction.bind(null, inv.id)} label="Remind" />
                    <ActionButton
                      action={revokeInvitationAction.bind(null, inv.id)}
                      label="Revoke"
                      variant="danger"
                      confirm={`Revoke the invitation to ${inv.email}? Their link stops working.`}
                    />
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-(color:--muted)">No invitations{status ? " with this status" : " yet"}.</p>
        )}
      </section>
    </div>
  );
}
