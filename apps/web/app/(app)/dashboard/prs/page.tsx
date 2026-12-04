import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import {
  EmptyState,
  List,
  Notice,
  PageHeader,
  Section,
} from "@/components/app/ui";
import { Pagination, PrItem } from "@/components/dashboard/pr-item";
import {
  LEVEL_FILTERS,
  PR_FILTERS,
  contributorProjects,
  contributorPullRequests,
  isContributor,
  parseLevelFilter,
  parsePrFilter,
  type LevelFilter,
  type PrFilter,
} from "@/lib/contributor";
import { requireUser } from "@/lib/dal";
import { activeSeason } from "@/lib/projects-server";

export const metadata: Metadata = {
  title: "Pull requests — Mergio",
};

type Search = {
  status?: string;
  level?: string;
  project?: string;
  page?: string;
  disputed?: string;
};
const first = (value: string | string[] | undefined) =>
  Array.isArray(value) ? value[0] : value;

function query(
  filters: {
    status: PrFilter | null;
    level: LevelFilter | null;
    project: string | null;
  },
  page = 1,
) {
  const params = new URLSearchParams();
  if (filters.status) params.set("status", filters.status);
  if (filters.level) params.set("level", filters.level);
  if (filters.project) params.set("project", filters.project);
  if (page > 1) params.set("page", String(page));
  const text = params.toString();
  return text ? `/dashboard/prs?${text}` : "/dashboard/prs";
}

export default async function PullRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ [K in keyof Search]?: string | string[] }>;
}) {
  const user = await requireUser();
  if (!(await isContributor(user.id))) redirect("/dashboard");
  const raw = await searchParams;
  const filters = {
    status: parsePrFilter(first(raw.status)),
    level: parseLevelFilter(first(raw.level)),
    project: first(raw.project)?.trim() || null,
  };
  const page = Math.max(1, Number.parseInt(first(raw.page) ?? "1", 10) || 1);

  const season = await activeSeason();
  const [result, projects] = season
    ? await Promise.all([
        contributorPullRequests(user.id, season, { ...filters, page }),
        contributorProjects(user.id, season),
      ])
    : [null, []];

  const filtered = Boolean(filters.status || filters.level || filters.project);

  return (
    <>
      <PageHeader
        title="Pull requests"
        description="Every pull request you opened on a participating project this season, and how it scored."
      />
      {first(raw.disputed) === "1" && (
        <Notice tone="success" title="Dispute sent">
          The organizers will review it, and its status shows on the pull
          request.
        </Notice>
      )}

      <div className="panel mb-4 flex flex-wrap items-center justify-between gap-x-6 gap-y-3 px-4 py-3">
        <nav aria-label="Filter by status" className="flex flex-wrap gap-1.5">
          <FilterLink
            href={query({ ...filters, status: null })}
            active={!filters.status}
            label="All"
          />
          {(Object.keys(PR_FILTERS) as PrFilter[]).map((key) => (
            <FilterLink
              key={key}
              href={query({ ...filters, status: key })}
              active={filters.status === key}
              label={PR_FILTERS[key].label}
            />
          ))}
        </nav>
        <form
          method="get"
          action="/dashboard/prs"
          className="flex flex-wrap items-center gap-2"
        >
          {filters.status && (
            <input type="hidden" name="status" value={filters.status} />
          )}
          <label className="field min-w-36 flex-none">
            <span className="sr-only">Level</span>
            <select
              name="level"
              defaultValue={filters.level ?? ""}
              className="min-h-9! text-sm!"
            >
              <option value="">Any level</option>
              {(Object.keys(LEVEL_FILTERS) as LevelFilter[]).map((key) => (
                <option key={key} value={key}>
                  {key[0]!.toUpperCase() + key.slice(1)}
                </option>
              ))}
            </select>
          </label>
          <label className="field min-w-44 flex-none">
            <span className="sr-only">Project</span>
            <select
              name="project"
              defaultValue={filters.project ?? ""}
              className="min-h-9! text-sm!"
            >
              <option value="">Any project</option>
              {projects.map((project) => (
                <option key={project.slug} value={project.slug}>
                  {project.name}
                </option>
              ))}
            </select>
          </label>
          <button className="btn btn-ghost btn-sm min-h-9!" type="submit">
            Apply
          </button>
          {filtered && (
            <Link
              className="px-1 text-sm text-(color:--muted) hover:text-(color:--text)"
              href="/dashboard/prs"
            >
              Clear
            </Link>
          )}
        </form>
      </div>

      <Section
        flush
        title={
          result
            ? `${result.total} ${result.total === 1 ? "pull request" : "pull requests"}`
            : "Pull requests"
        }
        icon="pr"
      >
        {result && result.pullRequests.length > 0 ? (
          <>
            <List>
              {result.pullRequests.map((pr) => (
                <PrItem key={pr.id} pr={pr} />
              ))}
            </List>
            <Pagination
              page={result.page}
              pages={result.pages}
              href={(n) => query(filters, n)}
            />
          </>
        ) : (
          <EmptyState
            animal="penguin"
            title={
              filtered
                ? "Nothing matches these filters"
                : "No pull requests yet"
            }
            action={
              filtered ? (
                <Link className="btn btn-ghost btn-sm" href="/dashboard/prs">
                  Clear filters
                </Link>
              ) : (
                <Link className="btn btn-ghost btn-sm" href="/projects">
                  Browse projects
                </Link>
              )
            }
          >
            {filtered
              ? "Try another status, level or project."
              : "Ones you open on participating projects appear here within a few minutes."}
          </EmptyState>
        )}
      </Section>
    </>
  );
}

function FilterLink({
  href,
  active,
  label,
}: {
  href: string;
  active: boolean;
  label: string;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      className={`rounded-full px-3 py-1.5 text-sm font-medium transition-colors ${
        active
          ? "bg-(color:--ice-soft) text-(color:--text) shadow-[inset_0_0_0_1px_rgba(var(--ice-rgb),.45)]"
          : "text-(color:--muted) hover:bg-(color:--ice-faint) hover:text-(color:--text)"
      }`}
    >
      {label}
    </Link>
  );
}
