import { prisma } from "@repo/db";
import type { Metadata } from "next";
import Link from "next/link";
import {
  EmptyState,
  List,
  Notice,
  PageHeader,
  Section,
  StatTile,
} from "@/components/app/ui";
import { Chip } from "@/components/dashboard/pr-item";
import { Icon } from "@/components/landing/icon";
import { requireUser } from "@/lib/dal";
import { formatDate, formatDateTime, signed } from "@/lib/format";
import { mentorOverview } from "@/lib/mentor-dashboard";
import { linkMentorInvites } from "@/lib/mentor-service";
import { activeSeason } from "@/lib/projects-server";

export const metadata: Metadata = {
  title: "Mentoring — Mergio",
};

export default async function MentorPage({
  searchParams,
}: {
  searchParams: Promise<{ flagged?: string | string[] }>;
}) {
  const user = await requireUser();
  await linkMentorInvites(user);
  const [season, mentorRegistration, flagged] = await Promise.all([
    activeSeason(),
    prisma.registration.findUnique({
      where: { userId_role: { userId: user.id, role: "MENTOR" } },
      select: { status: true },
    }),
    searchParams.then((params) => params.flagged === "1"),
  ]);
  const view = season ? await mentorOverview(user.id, season) : null;

  if (!view || view.projects.length === 0) {
    return (
      <>
        <PageHeader title="Review queue" />
        <section className="panel">
          <EmptyState
            animal="fox"
            title="No projects to mentor yet"
            action={
              !mentorRegistration && (
                <Link
                  className="btn btn-primary btn-sm"
                  href="/register?role=mentor"
                >
                  Register as a mentor
                </Link>
              )
            }
          >
            {mentorRegistration?.status === "PENDING"
              ? "Your mentor registration is waiting for an organizer. Once approved and added to a project by its admin, the project's review queue appears here."
              : mentorRegistration?.status === "APPROVED"
                ? "You're an approved mentor. A project admin adds you to their project from its dashboard, using your GitHub username."
                : "Register as a mentor, and ask a project admin to add you by your GitHub username."}
          </EmptyState>
        </section>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title="Review queue"
        description="Merged pull requests on your projects that still need a level label, so they score."
        meta={
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {view.projects.map((project) => (
              <li key={project.id}>
                <Link
                  href={
                    project.role === "ADMIN"
                      ? `/dashboard/projects/${project.slug}`
                      : `/projects/${project.slug}`
                  }
                  className="inline-flex items-center gap-2 rounded-full border border-(color:--border-strong) bg-(color:--ice-faint) px-3 py-1 text-sm hover:text-(color:--ice)"
                >
                  <Icon name="repo" size={13} />
                  {project.name}
                  <span className="kicker font-mono text-[10px] tracking-wider text-(color:--dim) uppercase">
                    {project.role === "ADMIN" ? "Admin" : "Mentor"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        }
      />

      {flagged && (
        <Notice tone="success" title="Flag sent to the organizers">
          Thanks for keeping the program fair.
        </Notice>
      )}

      {view.accessWarnings.length > 0 && (
        <Notice tone="warning" title="You can't apply labels on some repos yet">
          <p>
            Mentors need at least triage permission on GitHub. Ask the project
            admin to grant it.
          </p>
          <ul className="mt-1.5 mb-0 pl-5">
            {view.accessWarnings.map((warning) => (
              <li key={warning.repo}>
                <span className="font-mono">{warning.repo}</span> (
                {warning.project}): your role is {warning.role}
              </li>
            ))}
          </ul>
        </Notice>
      )}

      <section
        aria-label="Queue summary"
        className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4"
      >
        <StatTile
          icon="issue"
          label="Waiting for a label"
          tone={view.queue.length > 0 ? "gold" : undefined}
          value={view.queue.length}
          detail={
            view.urgentCount > 0
              ? `${view.urgentCount} urgent`
              : "Nothing urgent"
          }
        />
        <StatTile
          icon="check"
          label="Recently scored"
          value={view.recentScored.length}
          detail="Last 10 on your projects"
        />
        <StatTile
          icon="mentor"
          label="Mentor points"
          tone="ice"
          value={view.mentorPoints}
          detail="Reviews and labelled issues"
        />
      </section>

      <Section
        flush
        title="Waiting for a label"
        icon="issue"
        action={
          view.urgentCount > 0 && (
            <Chip tone="gold">{view.urgentCount} urgent</Chip>
          )
        }
      >
        {view.queue.length > 0 ? (
          <List>
            {view.queue.map((pr) => (
              <li
                key={pr.id}
                className={
                  pr.urgent ? "shadow-[inset_3px_0_0_var(--gold)]" : undefined
                }
              >
                <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                  <div className="min-w-[13rem] flex-1">
                    <a
                      href={pr.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-medium break-words hover:text-(color:--ice)"
                    >
                      {pr.title}
                    </a>
                    <p className="mt-0.5 mb-0 font-mono text-xs text-(color:--dim)">
                      {pr.repo}#{pr.number} · @{pr.authorLogin}
                      {pr.mergedAt
                        ? ` · merged ${formatDate(pr.mergedAt)}`
                        : ""}
                    </p>
                  </div>
                  {pr.urgent ? (
                    <Chip tone="gold">Urgent</Chip>
                  ) : (
                    <Chip tone="muted">Past 72 h</Chip>
                  )}
                </div>
                <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3">
                  <p className="m-0 text-sm text-(color:--muted)">
                    <span className="font-medium text-(color:--text)">
                      {pr.action}.
                    </span>{" "}
                    {pr.urgent && pr.labelDeadline
                      ? `Scored automatically if labelled by ${formatDateTime(pr.labelDeadline)}.`
                      : "It still scores as soon as it is labelled."}
                  </p>
                  <div className="flex items-center gap-4">
                    <a
                      href={pr.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-sm font-medium text-(color:--ice) hover:underline"
                    >
                      Label on GitHub ↗
                    </a>
                    <FlagLink id={pr.id} flagged={pr.flaggedByYou} />
                  </div>
                </div>
              </li>
            ))}
          </List>
        ) : (
          <EmptyState animal="seal" title="All caught up">
            Every merged pull request on your projects has its labels.
          </EmptyState>
        )}
      </Section>

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <Section flush title="Recently scored" icon="chart">
          {view.recentScored.length > 0 ? (
            <List>
              {view.recentScored.map((pr) => (
                <li key={pr.id}>
                  <div className="flex items-start justify-between gap-3">
                    <a
                      href={pr.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-w-0 font-medium break-words hover:text-(color:--ice)"
                    >
                      {pr.title}
                    </a>
                    <span className="font-mono text-sm font-semibold text-(color:--green) tabular-nums">
                      {signed(pr.points)}
                    </span>
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2">
                    <p className="m-0 font-mono text-xs text-(color:--dim)">
                      {pr.repo}#{pr.number} · @{pr.authorLogin}
                      {pr.levelName ? ` · ${pr.levelName}` : ""}
                    </p>
                    <FlagLink id={pr.id} flagged={pr.flaggedByYou} />
                  </div>
                </li>
              ))}
            </List>
          ) : (
            <EmptyState
              compact
              animal="owl"
              title="No scored pull requests yet"
            />
          )}
        </Section>

        <Section flush title="Mentor points" icon="mentor">
          <p className="m-0 px-6 pb-3 text-sm text-(color:--muted)">
            Earned for approving reviews on scored PRs and for labelling issues
            that get a scored PR.
          </p>
          {view.ledger.length > 0 ? (
            <List>
              {view.ledger.map((entry) => (
                <li
                  key={entry.id}
                  className="flex items-start justify-between gap-3"
                >
                  <div className="min-w-0 text-sm">
                    <p className="m-0">{entry.description}</p>
                    {entry.pullRequest && (
                      <a
                        href={entry.pullRequest.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-mono text-xs break-words text-(color:--dim) hover:text-(color:--ice)"
                      >
                        {entry.pullRequest.repo}#{entry.pullRequest.number}
                      </a>
                    )}
                  </div>
                  <span
                    className={`font-mono text-sm font-semibold tabular-nums ${entry.points > 0 ? "text-(color:--green)" : "text-[#E5484D]"}`}
                  >
                    {signed(entry.points)}
                  </span>
                </li>
              ))}
            </List>
          ) : (
            <p className="m-0 border-t border-(color:--panel-border) px-6 py-4 text-sm text-(color:--dim)">
              None yet.
            </p>
          )}
        </Section>
      </div>
    </>
  );
}

function FlagLink({ id, flagged }: { id: string; flagged: boolean }) {
  return flagged ? (
    <span className="font-mono text-xs text-(color:--dim)">Flagged by you</span>
  ) : (
    <Link
      href={`/dashboard/mentor/flag/${id}`}
      className="inline-flex items-center gap-1.5 text-xs font-medium text-(color:--muted) hover:text-[#E5484D]"
    >
      <Icon name="help" size={12} /> Flag the author
    </Link>
  );
}
