import { prisma } from "@repo/db";
import type { Metadata } from "next";
import Link from "next/link";
import {
  EmptyState,
  List,
  PageHeader,
  Section,
  StatTile,
} from "@/components/app/ui";
import { IdCardPanel } from "@/components/dashboard/id-card-panel";
import { IssueRow } from "@/components/dashboard/issue-row";
import { TeamCardPanel } from "@/components/dashboard/team-card-panel";
import { PrItem } from "@/components/dashboard/pr-item";
import { Icon } from "@/components/landing/icon";
import { FollowProjectButton } from "@/components/projects/follow-project-button";
import { excerpt } from "@/components/projects/markdown";
import { StatusBadge } from "@/components/projects/status-badge";
import { AUDIENCE_LABELS } from "@/lib/announcements-schema";
import { listPublicAnnouncements } from "@/lib/announcements-service";
import {
  contributorPullRequests,
  contributorStats,
  recommendedIssues,
  type ContributorStats,
  type SeasonInfo,
} from "@/lib/contributor";
import { getRoles, requireUser } from "@/lib/dal";
import { formatDate, formatDateTime, plural } from "@/lib/format";
import { mentorQueue } from "@/lib/mentor-dashboard";
import { linkMentorInvites } from "@/lib/mentor-service";
import { loadFollowedProjectsDashboard } from "@/lib/project-follows-service";
import { activeSeason } from "@/lib/projects-server";
import { roleInfo } from "@/lib/registration";

export const metadata: Metadata = {
  title: "Dashboard — Mergio",
};

const statusStyle = {
  APPROVED: { label: "Approved", color: "text-(color:--green)" },
  PENDING: { label: "Under review", color: "text-(color:--gold)" },
  REJECTED: { label: "Not approved", color: "text-[#E5484D]" },
} as const;

export default async function DashboardPage() {
  const user = await requireUser();
  await linkMentorInvites(user);
  const [registrations, projects, season, roles] = await Promise.all([
    prisma.registration.findMany({
      where: { userId: user.id },
      select: { id: true, role: true, status: true },
      orderBy: { createdAt: "asc" },
    }),
    prisma.project.findMany({
      where: { ownerId: user.id, season: { isActive: true } },
      orderBy: { createdAt: "asc" },
      select: {
        id: true,
        slug: true,
        name: true,
        status: true,
        _count: { select: { repos: true } },
      },
    }),
    activeSeason(),
    getRoles(),
  ]);
  const maintainer = registrations.some(
    (registration) =>
      registration.role === "MAINTAINER" && registration.status !== "REJECTED",
  );
  const contributor = registrations.some(
    (registration) =>
      registration.role === "CONTRIBUTOR" && registration.status === "APPROVED",
  );
  const announcementResult = await listPublicAnnouncements(
    roles,
    {
      limit: 2,
      isAuthenticated: true,
      hasMaintainerRegistration: maintainer,
    },
    prisma,
  );
  const topAnnouncements = announcementResult.ok
    ? announcementResult.announcements
    : [];
  const firstName = user.name.split(" ")[0] || user.githubLogin || "there";

  if (registrations.length === 0) {
    return (
      <>
        <TeamCardPanel login={user.githubLogin ?? null} />
        <section className="panel panel-featured mx-auto mt-6 max-w-2xl px-8 py-14 text-center sm:px-14">
          <span className="mx-auto mb-7 grid size-16 place-items-center rounded-full border border-(color:--panel-border-strong) bg-(color:--ice-soft) text-(color:--ice) shadow-[0_0_32px_-6px_var(--ice-glow)]">
            <Icon name="flake" size={28} />
          </span>
          <h1 className="bg-linear-to-b from-white from-35% to-[#BFE1FF] bg-clip-text pb-1 text-4xl leading-tight font-semibold tracking-tight text-balance text-transparent sm:text-5xl light:from-[#0E1726] light:to-[#1F5FB8]">
            Hey, {firstName}
          </h1>
          <p className="mx-auto mt-4 max-w-md text-lg text-(color:--muted)">
            You haven&apos;t registered yet. Pick how you want to take part. It
            takes a minute.
          </p>
          <Link className="btn btn-primary mt-9" href="/register">
            Register now
          </Link>
        </section>
      </>
    );
  }

  return (
    <>
      <PageHeader
        eyebrow={season?.name ?? "Mergio"}
        title={`Welcome back, ${firstName}`}
        meta={
          <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
            {registrations.map((registration) => {
              const status = statusStyle[registration.status];
              return (
                <li
                  key={registration.id}
                  className="inline-flex items-center gap-2 rounded-full border border-(color:--border-strong) bg-(color:--ice-faint) py-1 pr-3 pl-3.5 text-sm"
                >
                  <span className="font-medium">
                    {roleInfo[registration.role].label}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 font-mono text-[11px] tracking-wide uppercase ${status.color}`}
                  >
                    <span className="size-1.5 rounded-full bg-current" />
                    {status.label}
                  </span>
                </li>
              );
            })}
          </ul>
        }
        actions={
          contributor ? (
            <Link className="btn btn-primary btn-sm" href="/projects">
              <Icon name="repo" size={15} /> Find an issue
            </Link>
          ) : undefined
        }
      />

      {season && <SeasonWindow season={season} />}

      <IdCardPanel login={user.githubLogin ?? null} />
      <TeamCardPanel login={user.githubLogin ?? null} />

      {topAnnouncements.length > 0 && (
        <Section
          className="mb-4"
          title="Announcements"
          icon="megaphone"
          flush
          action={
            <Link
              className="text-sm font-medium text-(color:--ice) hover:underline"
              href="/announcements"
            >
              View all →
            </Link>
          }
        >
          <List>
            {topAnnouncements.map((item) => (
              <li key={item.id} className="app-row-link">
                <Link href={`/announcements#${item.id}`} className="group">
                  <span className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex flex-wrap items-center gap-2 font-medium group-hover:text-(color:--ice)">
                      {item.pinned && (
                        <span className="rounded-full bg-(color:--ice-soft) px-2 py-0.5 font-mono text-[10px] font-medium tracking-wider text-(color:--ice) uppercase">
                          Pinned
                        </span>
                      )}
                      {item.title}
                    </span>
                    <span className="font-mono text-[11px] text-(color:--dim)">
                      {AUDIENCE_LABELS[item.audience]} ·{" "}
                      {formatDate(
                        item.publishedAt
                          ? new Date(item.publishedAt)
                          : new Date(item.createdAt),
                      )}
                    </span>
                  </span>
                  <span className="mt-1 block text-sm text-(color:--muted)">
                    {excerpt(item.content, 140)}
                  </span>
                </Link>
              </li>
            ))}
          </List>
        </Section>
      )}

      {season && <MentoringSummary userId={user.id} season={season} />}

      {contributor && season && (
        <ContributorView userId={user.id} season={season} />
      )}

      <FollowedProjectsSection userId={user.id} season={season} />

      {maintainer && (
        <Section
          className="mt-4"
          title="Your projects"
          icon="repo"
          action={
            <Link className="btn btn-ghost btn-sm" href="/projects/new">
              Submit a project
            </Link>
          }
        >
          {projects.length > 0 ? (
            <ul className="m-0 grid list-none gap-3 p-0 sm:grid-cols-2">
              {projects.map((project) => (
                <li key={project.id}>
                  <Link
                    href={
                      project.status === "APPROVED"
                        ? `/dashboard/projects/${project.slug}`
                        : `/projects/${project.slug}/manage`
                    }
                    className="group flex h-full flex-col gap-3 rounded-xl border border-(color:--panel-border) bg-(color:--ice-faint) p-4 transition-colors hover:border-(color:--panel-border-strong)"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <span className="font-semibold group-hover:text-(color:--ice)">
                        {project.name}
                      </span>
                      <StatusBadge status={project.status} />
                    </div>
                    <span className="mt-auto flex items-center justify-between text-xs text-(color:--dim)">
                      <span className="font-mono">
                        {plural(project._count.repos, "repo")}
                      </span>
                      <span className="text-(color:--muted) group-hover:text-(color:--ice)">
                        {project.status === "APPROVED"
                          ? "Open workspace →"
                          : "Continue application →"}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState
              compact
              animal="bear"
              title="No project yet"
              action={
                <Link className="btn btn-primary btn-sm" href="/projects/new">
                  Start an application
                </Link>
              }
            >
              Apply with your open-source project for this season. You can save
              a draft and submit it when it is ready.
            </EmptyState>
          )}
        </Section>
      )}

      {!contributor && (
        <section className="panel mt-4 flex flex-wrap items-center justify-between gap-4 px-6 py-5">
          <p className="m-0 flex max-w-xl items-center gap-3 text-(color:--muted)">
            <span className="text-(color:--ice)">
              <Icon name="chart" size={18} />
            </span>
            Want to earn points too? Add the contributor role to have your
            merged pull requests scored.
          </p>
          <Link className="btn btn-ghost btn-sm" href="/register">
            Add the contributor role
          </Link>
        </section>
      )}
    </>
  );
}

/** Followed projects and their latest open program issues, for every signed-in user. */
async function FollowedProjectsSection({
  userId,
  season,
}: {
  userId: string;
  season: SeasonInfo | null;
}) {
  const data = await loadFollowedProjectsDashboard(userId, season, {}, prisma);

  return (
    <Section
      className="mt-4"
      title="Followed projects"
      icon="repo"
      action={
        <Link
          className="text-sm font-medium text-(color:--ice) hover:underline"
          href="/projects"
        >
          Browse projects
        </Link>
      }
    >
      {!data.hasActiveSeason ? (
        <p className="m-0 text-sm text-(color:--muted)">
          There isn&apos;t an active season right now. Once a season starts,
          projects you follow and their open issues will show up here.
        </p>
      ) : data.projects.length === 0 ? (
        <EmptyState
          compact
          animal="seal"
          title="No followed projects yet"
          action={
            <Link className="btn btn-ghost btn-sm" href="/projects">
              Browse projects
            </Link>
          }
        >
          Follow participating projects to track their open issues here.
        </EmptyState>
      ) : (
        <>
          <ul className="m-0 list-none p-0">
            {data.projects.map((item) => (
              <li
                key={item.project.id}
                className="flex flex-wrap items-center justify-between gap-3 border-b border-(color:--panel-border) py-3.5 first:pt-0 last:border-b-0 last:pb-0"
              >
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/projects/${item.project.slug}`}
                    className="font-medium hover:text-(color:--ice)"
                  >
                    {item.project.name}
                  </Link>
                  <p className="m-0 mt-0.5 font-mono text-xs text-(color:--dim)">
                    {plural(item.project.repos.length, "repo")} ·{" "}
                    {item.project.license}
                    {item.project.techStack.length > 0
                      ? ` · ${item.project.techStack.slice(0, 3).join(", ")}`
                      : ""}
                  </p>
                </div>
                <FollowProjectButton
                  projectId={item.project.id}
                  projectName={item.project.name}
                  initialFollowed={true}
                  initialFollowerCount={item.followerCount}
                  isSignedIn={true}
                  returnTo="/dashboard"
                  compact
                />
              </li>
            ))}
          </ul>

          <div className="mt-6 border-t border-(color:--panel-border) pt-5">
            <h3 className="m-0 font-mono text-xs font-medium tracking-[.14em] text-(color:--dim) uppercase">
              Recent open issues
            </h3>
            {data.issues.length > 0 ? (
              <ul className="mt-4 mb-0 list-none p-0">
                {data.issues.map((issue) => (
                  <IssueRow key={issue.id} issue={issue} />
                ))}
              </ul>
            ) : (
              <p className="mt-3 mb-0 text-sm text-(color:--muted)">
                No open program issues across your followed projects right now.
              </p>
            )}
          </div>
        </>
      )}
    </Section>
  );
}

/** The contribution window as a progress bar: before, during (day N of M) and after. */
function SeasonWindow({ season }: { season: SeasonInfo }) {
  const start = season.codingStartsAt;
  const end = season.codingEndsAt;
  const now = new Date();
  if (!start || !end) {
    return (
      <div className="panel mb-4 flex items-center gap-3 px-6 py-4 text-sm text-(color:--muted)">
        <span className="text-(color:--ice)">
          <Icon name="calendar" size={16} />
        </span>
        Scoring opens when the contribution window starts. Dates are announced
        soon.
      </div>
    );
  }
  const total = Math.max(
    1,
    Math.round((end.getTime() - start.getTime()) / 864e5),
  );
  const day = Math.min(
    total,
    Math.max(0, Math.ceil((now.getTime() - start.getTime()) / 864e5)),
  );
  const live = now >= start && now <= end;
  const percent = now < start ? 0 : now > end ? 100 : (day / total) * 100;
  return (
    <div className="panel mb-4 px-6 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <p className="m-0 flex items-center gap-2.5 font-medium">
          <span
            className={live ? "text-(color:--green)" : "text-(color:--ice)"}
          >
            <Icon name="calendar" size={16} />
          </span>
          {now < start
            ? `Scoring opens ${formatDateTime(start)}`
            : now > end
              ? `The contribution window closed ${formatDate(end)}`
              : `Contribution window · day ${day} of ${total}`}
        </p>
        <p className="m-0 font-mono text-xs text-(color:--dim)">
          {formatDate(start)} → {formatDate(end)}
          {live ? ` · ${plural(total - day, "day")} left` : ""}
        </p>
      </div>
      <div
        className="mt-3 h-1.5 overflow-hidden rounded-full bg-(color:--border-strong)"
        role="progressbar"
        aria-label="Contribution window"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(percent)}
      >
        <div
          className="h-full rounded-full bg-linear-to-r from-[#46D2BE] via-(color:--ice) to-[#9678FF]"
          style={{ width: `${percent}%` }}
        />
      </div>
    </div>
  );
}

/** For mentors and project admins: how many merged PRs wait for a label. */
async function MentoringSummary({
  userId,
  season,
}: {
  userId: string;
  season: SeasonInfo;
}) {
  const { projects, pullRequests } = await mentorQueue(userId, season);
  if (projects.length === 0) return null;
  const urgent = pullRequests.filter((pr) => pr.urgent).length;
  const waiting = pullRequests.length > 0;
  return (
    <section
      className={`panel mb-4 flex flex-wrap items-center justify-between gap-4 px-6 py-5 ${waiting ? "app-stat-gold" : ""}`}
    >
      <div className="flex items-center gap-4">
        <span
          className={`grid size-11 flex-none place-items-center rounded-xl border ${waiting ? "border-(color:--gold)/40 text-(color:--gold)" : "border-(color:--panel-border-strong) text-(color:--green)"}`}
        >
          <Icon name={waiting ? "issue" : "check"} size={20} />
        </span>
        <div>
          <p className="m-0 font-semibold">
            {waiting
              ? `${plural(pullRequests.length, "merged pull request")} waiting for your label`
              : "Review queue is clear"}
          </p>
          <p className="mt-0.5 mb-0 text-sm text-(color:--muted)">
            {waiting
              ? urgent > 0
                ? `${urgent} urgent: label them before the grace window ends so they score.`
                : "They still score as soon as they're labelled."
              : `Every merged pull request on your ${plural(projects.length, "project")} is labelled.`}
          </p>
        </div>
      </div>
      <Link
        className={`btn btn-sm ${waiting ? "btn-primary" : "btn-ghost"}`}
        href="/dashboard/mentor"
      >
        {waiting ? "Review now" : "Open review queue"}
      </Link>
    </section>
  );
}

async function ContributorView({
  userId,
  season,
}: {
  userId: string;
  season: SeasonInfo;
}) {
  const [stats, recent, recommended] = await Promise.all([
    contributorStats(userId, season),
    contributorPullRequests(userId, season, { pageSize: 5 }),
    recommendedIssues(userId, season),
  ]);

  return (
    <>
      <StatTiles stats={stats} />

      <div className="mt-4 grid items-start gap-4 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
        <Section
          title="Your pull requests"
          icon="pr"
          flush
          action={
            recent.total > 0 && (
              <Link
                className="text-sm font-medium text-(color:--ice) hover:underline"
                href="/dashboard/prs"
              >
                View all {recent.total} →
              </Link>
            )
          }
        >
          {recent.pullRequests.length > 0 ? (
            <List>
              {recent.pullRequests.map((pr) => (
                <PrItem key={pr.id} pr={pr} />
              ))}
            </List>
          ) : (
            <EmptyState
              animal="penguin"
              title="No pull requests yet"
              action={
                <Link className="btn btn-ghost btn-sm" href="/projects">
                  Browse projects
                </Link>
              }
            >
              Pick an issue below, open a pull request, and it shows up here
              within a few minutes with its status and points.
            </EmptyState>
          )}
        </Section>

        <div className="grid gap-4">
          <Section
            title="Recommended for you"
            icon="sprout"
            flush
            action={
              <Link
                className="text-sm font-medium text-(color:--ice) hover:underline"
                href="/projects"
              >
                Browse projects
              </Link>
            }
          >
            {recommended.issues.length > 0 ? (
              <List>
                {recommended.issues.map((issue) => (
                  <li key={issue.id} className="app-row-link">
                    <a
                      href={issue.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="group"
                    >
                      <span className="flex items-start justify-between gap-3">
                        <span className="min-w-0 text-sm font-medium break-words group-hover:text-(color:--ice)">
                          {issue.title}
                        </span>
                        {issue.levelName && (
                          <span className="flex-none rounded-md border border-(color:--panel-border) px-1.5 font-mono text-[11px] whitespace-nowrap text-(color:--muted)">
                            {issue.points} pts
                          </span>
                        )}
                      </span>
                      <span className="mt-1 block font-mono text-xs text-(color:--dim)">
                        {issue.project.name} · #{issue.number}
                        {issue.levelName ? ` · ${issue.levelName}` : ""}
                      </span>
                    </a>
                  </li>
                ))}
              </List>
            ) : (
              <EmptyState compact animal="owl" title="No open issues yet">
                Labelled issues from participating projects appear here as soon
                as maintainers add them.
              </EmptyState>
            )}
          </Section>

          <Section
            title={`Badges · ${stats.badges.length} of ${stats.totalBadges}`}
            icon="award"
          >
            {stats.badges.length > 0 ? (
              <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                {stats.badges.map((badge) => (
                  <li
                    key={badge.key}
                    title={`${badge.description} Earned ${formatDate(badge.earnedAt)}.`}
                    className="inline-flex items-center gap-2 rounded-full border border-(color:--gold)/35 bg-(color:--gold)/[.08] px-3 py-1 text-sm"
                  >
                    <span className="text-(color:--gold)">
                      <Icon name="award" size={14} />
                    </span>
                    {badge.name}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="m-0 text-sm text-(color:--muted)">
                Your first scored pull request earns your first badge.
              </p>
            )}
          </Section>
        </div>
      </div>
    </>
  );
}

function StatTiles({ stats }: { stats: ContributorStats }) {
  const progress = stats.nextBadge;
  return (
    <section
      aria-label="Your stats"
      className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4"
    >
      <StatTile
        icon="chart"
        label="Points"
        tone="ice"
        value={stats.points}
        detail={
          stats.heldPoints > 0
            ? `+${stats.heldPoints} held by the daily cap`
            : plural(stats.pullRequests.scored, "scored PR")
        }
      />
      <StatTile
        icon="trophy"
        label="Rank"
        value={stats.rank ? `#${stats.rank}` : "—"}
        detail={
          stats.leaderboardPhase !== "live"
            ? stats.leaderboardPhase === "final"
              ? "Final rank"
              : "Frozen rank · your points still count"
            : stats.rank && stats.rankedContributors
              ? `of ${stats.rankedContributors} ranked`
              : "Score a PR to get ranked"
        }
      />
      <StatTile
        icon="calendar"
        label="This week"
        value={stats.weeklyRank ? `#${stats.weeklyRank}` : "—"}
        detail={`${stats.weeklyPoints} pts since ${formatDate(stats.weekStart)}`}
      />
      <StatTile icon="award" label="Next badge">
        {progress ? (
          <>
            <p className="mt-3 mb-0 text-lg leading-tight font-semibold">
              {progress.name}
            </p>
            <div
              className="mt-3 h-1.5 overflow-hidden rounded-full bg-(color:--border-strong)"
              role="progressbar"
              aria-valuemin={0}
              aria-valuemax={progress.target}
              aria-valuenow={progress.current}
              aria-label={`${progress.name} progress`}
            >
              <div
                className="h-full rounded-full bg-(color:--gold)"
                style={{
                  width: `${(progress.current / progress.target) * 100}%`,
                }}
              />
            </div>
            <p className="mt-2 mb-0 text-xs text-(color:--dim)">
              {progress.current} of {progress.target} · {progress.description}
            </p>
          </>
        ) : (
          <p className="mt-3 mb-0 text-sm text-(color:--muted)">
            Every count badge earned.
          </p>
        )}
      </StatTile>
    </section>
  );
}
