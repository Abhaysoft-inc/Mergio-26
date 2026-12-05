import { prisma } from "@repo/db";
import type { Metadata } from "next";
import { requireAdmin } from "@/lib/dal";
import { emailConfigured } from "@repo/email/server";
import { formatDate } from "@/lib/format";
import { teamCodeStatus, type TeamCodeStatus } from "@/lib/team-codes";
import { ActionButton } from "../emails/action-button";
import {
  removeTeamMemberAction,
  resendTeamInviteAction,
  revokeTeamCodeAction,
} from "./actions";
import { CreateCodesForm } from "./create-codes-form";
import { TeamInviteForm } from "./invite-form";

export const metadata: Metadata = { title: "Organizing team" };

const WEB_URL = process.env.NEXT_PUBLIC_WEB_URL || "https://mergio.in";

const STATUS_STYLE: Record<TeamCodeStatus, { label: string; color: string }> = {
  active: { label: "Active", color: "text-(color:--green)" },
  used: { label: "Used", color: "text-(color:--muted)" },
  expired: { label: "Expired", color: "text-[#E0A030]" },
  revoked: { label: "Revoked", color: "text-[#E5484D]" },
};

export default async function TeamPage() {
  await requireAdmin();
  const [codes, members] = await Promise.all([
    prisma.teamCode.findMany({
      orderBy: { createdAt: "desc" },
      take: 300,
      include: {
        createdBy: { select: { name: true } },
        members: { select: { user: { select: { githubLogin: true } } } },
      },
    }),
    prisma.teamMember.findMany({
      orderBy: { createdAt: "asc" },
      include: {
        user: { select: { name: true, githubLogin: true, image: true } },
      },
    }),
  ]);
  const now = new Date();

  return (
    <div className="p-8">
      <h1 className="m-0 text-2xl font-semibold tracking-tight">
        Organizing team
      </h1>
      <p className="mt-2 max-w-3xl text-(color:--muted)">
        Give the people helping run Mergio a code. They sign in on mergio.in,
        enter it at <span className="font-mono">{WEB_URL}/team/join</span>, and
        get a black-and-gold Organizing Team ID card with the role you set, plus
        a public page at{" "}
        <span className="font-mono">{WEB_URL}/team/&lt;github-login&gt;</span>{" "}
        as proof.
      </p>

      <section className="panel mt-6 p-6">
        <h2 className="m-0 text-lg font-semibold">Invite by email</h2>
        <p className="m-0 mt-1 text-sm text-(color:--muted)">
          Each person gets their own single-use code in an email with their
          designation and team, and a button that opens the claim page with the
          code filled in. The email text is the &ldquo;Organizing team ID
          card&rdquo; template under Emails → Templates.
        </p>
        {!emailConfigured() && (
          <p className="form-alert mt-3" role="status">
            Email isn&apos;t set up on this server yet (no RESEND_API_KEY):
            invitations wait in Emails → Outbox and go out once it is.
          </p>
        )}
        <TeamInviteForm />
      </section>

      <section className="panel mt-6 p-6">
        <h2 className="m-0 text-lg font-semibold">Create codes</h2>
        <p className="m-0 mt-1 text-sm text-(color:--muted)">
          Codes to hand out yourself (chat, in person), without an email.
        </p>
        <CreateCodesForm webUrl={WEB_URL} />
      </section>

      <section className="panel mt-6 p-6">
        <h2 className="m-0 text-lg font-semibold">Team · {members.length}</h2>
        {members.length ? (
          <ul className="m-0 mt-4 list-none p-0">
            {members.map((m) => (
              <li
                key={m.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-(color:--border) py-3 last:border-b-0"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {m.user.image ? (
                    // eslint-disable-next-line @next/next/no-img-element -- remote GitHub avatar, no image loader configured
                    <img
                      src={m.user.image}
                      alt=""
                      width={36}
                      height={36}
                      className="size-9 rounded-full"
                    />
                  ) : (
                    <span className="size-9 rounded-full bg-(color:--ice-soft)" />
                  )}
                  <div className="min-w-0">
                    <div className="font-medium">
                      {m.user.name}{" "}
                      {m.user.githubLogin && (
                        <span className="font-mono text-sm text-(color:--muted)">
                          @{m.user.githubLogin}
                        </span>
                      )}
                    </div>
                    <div className="text-sm text-(color:--dim)">
                      {m.title}
                      {m.team ? ` · ${m.team} team` : ""} · since{" "}
                      {formatDate(m.createdAt)}
                    </div>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {m.user.githubLogin && (
                    <a
                      className="btn btn-ghost btn-sm"
                      href={`${WEB_URL}/team/${m.user.githubLogin}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      View card
                    </a>
                  )}
                  <ActionButton
                    action={removeTeamMemberAction.bind(null, m.id)}
                    label="Remove"
                    variant="danger"
                    confirm={`Remove ${m.user.name} from the organizing team? Their team card and its page stop working.`}
                  />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 mt-3 text-(color:--muted)">
            Nobody has used a code yet.
          </p>
        )}
      </section>

      <section className="panel mt-6 p-6">
        <h2 className="m-0 text-lg font-semibold">Codes · {codes.length}</h2>
        {codes.length ? (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-(color:--dim)">
                <tr>
                  <th className="py-2 pr-4 font-medium">Code</th>
                  <th className="py-2 pr-4 font-medium">Role</th>
                  <th className="py-2 pr-4 font-medium">Sent to</th>
                  <th className="py-2 pr-4 font-medium">Used</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 pr-4 font-medium">Created</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {codes.map((c) => {
                  const status = teamCodeStatus(c, now);
                  const style = STATUS_STYLE[status];
                  // Emailed codes read as an invitation: invited, then claimed.
                  const label =
                    c.email && status === "active"
                      ? "Invited"
                      : c.email && status === "used"
                        ? "Claimed"
                        : style.label;
                  return (
                    <tr
                      key={c.id}
                      className="border-t border-(color:--border) align-top"
                    >
                      <td className="py-2.5 pr-4 font-mono tracking-wider">
                        {c.code}
                      </td>
                      <td className="py-2.5 pr-4">
                        {c.title}
                        {c.team && (
                          <span className="text-(color:--dim)">
                            {" "}
                            · {c.team}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 pr-4">
                        {c.email ? (
                          <>
                            {c.name ? `${c.name} · ` : ""}
                            <span className="text-(color:--muted)">
                              {c.email}
                            </span>
                            {c.sentAt && (
                              <div className="text-xs text-(color:--dim)">
                                emailed {formatDate(c.sentAt)}
                                {c.sentCount > 1 ? ` · ${c.sentCount}×` : ""}
                              </div>
                            )}
                          </>
                        ) : (
                          <span className="text-(color:--dim)">—</span>
                        )}
                      </td>
                      <td className="py-2.5 pr-4">
                        {c.uses}/{c.maxUses}
                        {c.members.length > 0 && (
                          <div className="text-xs text-(color:--dim)">
                            {c.members
                              .map((m) =>
                                m.user.githubLogin
                                  ? `@${m.user.githubLogin}`
                                  : "",
                              )
                              .filter(Boolean)
                              .join(", ")}
                          </div>
                        )}
                      </td>
                      <td className={`py-2.5 pr-4 font-medium ${style.color}`}>
                        {label}
                        {c.expiresAt && status === "active" && (
                          <div className="text-xs font-normal text-(color:--dim)">
                            until {formatDate(c.expiresAt)}
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 pr-4 text-(color:--dim)">
                        {formatDate(c.createdAt)}
                        {c.createdBy ? ` · ${c.createdBy.name}` : ""}
                      </td>
                      <td className="py-2.5 text-right">
                        {status === "active" && c.email && (
                          <ActionButton
                            action={resendTeamInviteAction.bind(null, c.id)}
                            label="Resend"
                          />
                        )}{" "}
                        {status === "active" && (
                          <ActionButton
                            action={revokeTeamCodeAction.bind(null, c.id)}
                            label="Revoke"
                            variant="danger"
                            confirm={`Revoke ${c.code}? It stops working; people who already used it keep their card.`}
                          />
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="m-0 mt-3 text-(color:--muted)">No codes yet.</p>
        )}
      </section>
    </div>
  );
}
