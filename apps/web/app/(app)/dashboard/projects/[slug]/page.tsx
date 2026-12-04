import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Chip } from "@/components/dashboard/pr-item";
import { Icon } from "@/components/landing/icon";
import { ProjectWorkspaceHeader } from "@/components/app/project-tabs";
import {
  EmptyState,
  List,
  Notice,
  Section,
  StatTile,
} from "@/components/app/ui";
import { requireUser } from "@/lib/dal";
import { formatDate, signed } from "@/lib/format";
import { githubAppInstallUrl } from "@/lib/project-status";
import { adminProject, projectAdminView } from "@/lib/project-dashboard";
import { activeSeason } from "@/lib/projects-server";
import { addMentorAction, removeMentorAction } from "../../actions";
import { MentorsPanel } from "./mentors-panel";

export const metadata: Metadata = {
  title: "Project dashboard - Mergio",
};

const STATUS_LABELS: Record<
  string,
  { label: string; tone: "ice" | "muted" | "gold" | "green" | "red" }
> = {
  OPEN: { label: "Open", tone: "ice" },
  CLOSED: { label: "Closed", tone: "muted" },
  AWAITING_LABEL: { label: "Needs label", tone: "gold" },
  SCORED: { label: "Scored", tone: "green" },
  NOT_ELIGIBLE: { label: "Not eligible", tone: "red" },
  INVALIDATED: { label: "Invalidated", tone: "red" },
};

export default async function ProjectDashboardPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const user = await requireUser();
  const [{ slug }, season] = await Promise.all([params, activeSeason()]);
  if (!season) notFound();
  // Only the project admin (and organizers) get anything but a 404.
  const project = await adminProject(slug, season, user);
  if (!project) notFound();
  const view = await projectAdminView(project.id, season);
  const installUrl = githubAppInstallUrl();
  const notTracked = view.repos.filter(
    (repo) => repo.approval === "APPROVED" && repo.trackingStatus !== "ACTIVE",
  );

  return (
    <>
      <ProjectWorkspaceHeader project={project} active="overview" />

      {notTracked.length > 0 && (
        <Notice
          tone="warning"
          title={`${notTracked.length === 1 ? "A repo isn't" : `${notTracked.length} repos aren't`} tracked yet`}
        >
          <p>
            Contributions only score on repos where the Mergio GitHub App is
            installed.
          </p>
          {installUrl && (
            <a
              className="btn btn-primary btn-sm mt-3"
              href={installUrl}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="github" size={15} /> Install the GitHub App
            </a>
          )}
        </Notice>
      )}

      <section
        aria-label="Pull request stats"
        className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4"
      >
        <StatTile
          icon="pr"
          label="Pull requests"
          value={view.stats.total}
          detail={`${view.stats.open} open · ${view.stats.merged} merged`}
        />
        <StatTile
          icon="check"
          label="Scored"
          value={view.stats.scored}
          detail={view.stats.byLevel
            .map((level) => `${level.count} ${level.name.toLowerCase()}`)
            .join(" · ")}
        />
        <StatTile
          icon="chart"
          label="Points awarded"
          tone="ice"
          value={view.stats.points}
          detail={`${view.contributors.length} contributors`}
        />
        <StatTile
          icon="issue"
          label="Needs attention"
          tone={view.stats.awaitingLabel > 0 ? "gold" : undefined}
          value={view.stats.awaitingLabel}
          detail={`waiting for a label · ${view.stats.notEligible} not eligible`}
        />
      </section>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-2">
        <Section flush title="Repo health" icon="repo">
          <List>
            {view.repos.map((repo) => (
              <li key={repo.id}>
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <a
                    href={`https://github.com/${repo.fullName}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-mono text-sm hover:text-(color:--ice)"
                  >
                    {repo.fullName}
                  </a>
                  {repo.lastSyncedAt && (
                    <span className="font-mono text-xs text-(color:--dim)">
                      synced {formatDate(repo.lastSyncedAt)}
                    </span>
                  )}
                </div>
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {repo.approval !== "APPROVED" && (
                    <Chip tone={repo.approval === "PENDING" ? "gold" : "red"}>
                      {repo.approval === "PENDING"
                        ? "Waiting for organizer"
                        : "Not accepted"}
                    </Chip>
                  )}
                  <Chip
                    tone={
                      repo.trackingStatus === "ACTIVE"
                        ? "green"
                        : repo.trackingStatus === "SUSPENDED"
                          ? "red"
                          : "gold"
                    }
                  >
                    {repo.trackingStatus === "ACTIVE"
                      ? "App installed"
                      : repo.trackingStatus === "SUSPENDED"
                        ? "Tracking suspended"
                        : "App not installed"}
                  </Chip>
                  <Chip
                    tone={
                      repo.missingLabels === null
                        ? "muted"
                        : repo.missingLabels.length === 0
                          ? "green"
                          : "gold"
                    }
                  >
                    {repo.missingLabels === null
                      ? "Labels not checked"
                      : repo.missingLabels.length === 0
                        ? "Labels ready"
                        : `${repo.missingLabels.length} labels missing`}
                  </Chip>
                </div>
                {repo.missingLabels && repo.missingLabels.length > 0 && (
                  <p className="mt-2 mb-0 text-sm text-(color:--muted)">
                    Create these on GitHub, or give the app Issues write
                    permission:{" "}
                    <span className="font-mono text-xs">
                      {repo.missingLabels.join(", ")}
                    </span>
                  </p>
                )}
              </li>
            ))}
          </List>
          <p className="m-0 border-t border-(color:--panel-border) px-6 py-3 text-xs text-(color:--dim)">
            Program labels:{" "}
            <span className="font-mono">{view.labelNames.join(", ")}</span>
          </p>
        </Section>

        <Section
          title={`Mentors · ${view.activeMentors} active${project.expectedMentors > 0 ? ` of ${project.expectedMentors} expected` : ""}`}
          icon="mentor"
        >
          <MentorsPanel
            mentors={view.mentors}
            inviteUrl={view.inviteUrl}
            addAction={addMentorAction.bind(null, project.id, project.slug)}
            removeAction={removeMentorAction.bind(
              null,
              project.id,
              project.slug,
            )}
          />
        </Section>
      </div>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.3fr)]">
        <Section flush title="Contributors" icon="trophy">
          {view.contributors.length > 0 ? (
            <ol className="app-list m-0 list-none p-0">
              {view.contributors.slice(0, 25).map((person, index) => (
                <li key={person.login} className="flex items-center gap-3">
                  <span className="w-6 flex-none text-right font-mono text-xs text-(color:--dim)">
                    {index + 1}
                  </span>
                  <a
                    href={`https://github.com/${person.login}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-w-0 flex-1 truncate hover:text-(color:--ice)"
                  >
                    @{person.login}
                    {!person.registered && (
                      <span className="ml-2 font-mono text-[11px] text-(color:--dim)">
                        not registered
                      </span>
                    )}
                  </a>
                  <span className="font-mono text-xs whitespace-nowrap text-(color:--muted) tabular-nums">
                    {person.scored}/{person.prs} scored ·{" "}
                    <span className="text-(color:--text)">
                      {person.points} pts
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          ) : (
            <EmptyState compact animal="fox" title="No contributors yet" />
          )}
        </Section>

        <Section flush title="Recent pull requests" icon="pr">
          {view.recent.length > 0 ? (
            <List>
              {view.recent.map((pr) => {
                const status = STATUS_LABELS[pr.status]!;
                return (
                  <li key={pr.id}>
                    <div className="flex items-start justify-between gap-3">
                      <a
                        href={pr.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-w-0 text-sm font-medium break-words hover:text-(color:--ice)"
                      >
                        {pr.title}
                      </a>
                      <Chip tone={status.tone}>{status.label}</Chip>
                    </div>
                    <p className="mt-0.5 mb-0 font-mono text-xs text-(color:--dim)">
                      {pr.repo}#{pr.number} · @{pr.authorLogin}
                      {pr.levelName ? ` · ${pr.levelName}` : ""}
                      {pr.status === "SCORED" ? ` · ${signed(pr.points)}` : ""}
                    </p>
                  </li>
                );
              })}
            </List>
          ) : (
            <EmptyState compact animal="penguin" title="No pull requests yet" />
          )}
        </Section>
      </div>
    </>
  );
}
