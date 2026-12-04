import { prisma } from "@repo/db";
import type { Metadata } from "next";
import Link from "next/link";
import { EmptyState, PageHeader } from "@/components/app/ui";
import { Icon } from "@/components/landing/icon";
import { excerpt } from "@/components/projects/markdown";
import { ProjectLogo } from "@/components/projects/project-logo";
import { activeSeason, countedRepo, liveProject } from "@/lib/projects-server";
import { ProjectFilters } from "./project-filters";

export const metadata: Metadata = {
  title: "Projects — Mergio",
  description: "Open-source projects taking part in Mergio this season.",
};

export default async function ProjectsPage({
  searchParams,
}: {
  searchParams: Promise<{ tag?: string | string[]; q?: string | string[] }>;
}) {
  const params = await searchParams;
  const first = (value: string | string[] | undefined) =>
    (Array.isArray(value) ? value[0] : value)?.trim() || null;
  const tag = first(params.tag);
  const q = first(params.q)?.slice(0, 100) ?? null;
  const season = await activeSeason();

  const [projects, allTags] = season
    ? await Promise.all([
        prisma.project.findMany({
          where: {
            seasonId: season.id,
            ...liveProject,
            ...(tag ? { techStack: { has: tag } } : {}),
            ...(q
              ? {
                  OR: [
                    { name: { contains: q, mode: "insensitive" as const } },
                    { description: { contains: q, mode: "insensitive" as const } },
                    { techStack: { has: q } },
                  ],
                }
              : {}),
          },
          orderBy: { approvedAt: "asc" },
          include: {
            repos: {
              where: countedRepo,
              orderBy: { createdAt: "asc" },
              select: { owner: true, name: true },
            },
          },
        }),
        // Tags across every live project, for the filter (independent of the current filter).
        prisma.project
          .findMany({
            where: { seasonId: season.id, ...liveProject },
            select: { techStack: true },
          })
          .then((rows) =>
            [...new Set(rows.flatMap((row) => row.techStack))].sort((a, b) =>
              a.localeCompare(b),
            ),
          ),
      ])
    : [[], []];

  const filtered = Boolean(q || tag);

  return (
    <div className="w-full">
      <PageHeader
        eyebrow={season?.name ?? "Mergio"}
        title="Projects"
        description="Open-source projects taking part this season. Pick one that matches your skills, then find an issue in its repos."
        actions={
          <Link className="btn btn-ghost btn-sm" href="/projects/new">
            Submit a project
          </Link>
        }
      />

      {allTags.length > 0 && <ProjectFilters q={q ?? ""} tag={tag} tags={allTags} />}

      {projects.length > 0 && (
        <p className="mt-6 mb-0 text-sm text-(color:--muted)" aria-live="polite">
          {projects.length} {projects.length === 1 ? "project" : "projects"}
          {filtered && (
            <>
              {" "}matching
              {q && (
                <>
                  {" "}&ldquo;<span className="text-(color:--text)">{q}</span>&rdquo;
                </>
              )}
              {tag && (
                <>
                  {" "}in <span className="text-(color:--text)">{tag}</span>
                </>
              )}
            </>
          )}
        </p>
      )}

      {projects.length > 0 ? (
        <ul className="mt-4 grid list-none gap-4 p-0 sm:grid-cols-2 xl:grid-cols-3">
          {projects.map((project) => (
            <li key={project.id}>
              <ProjectCard project={project} activeTag={tag} />
            </li>
          ))}
        </ul>
      ) : (
        <div className="panel mt-6">
          <EmptyState
            animal="bear"
            title={filtered ? "No projects match" : "No projects yet"}
            action={
              filtered && (
                <Link className="btn btn-ghost btn-sm" href="/projects">
                  See all projects
                </Link>
              )
            }
          >
            {filtered
              ? "Try a different search or technology."
              : "Projects show up here once they're approved. Maintainers can submit theirs now."}
          </EmptyState>
        </div>
      )}
    </div>
  );
}

const MAX_TAGS = 4;

function ProjectCard({
  project,
  activeTag,
}: {
  project: {
    slug: string;
    name: string;
    description: string;
    license: string;
    logoUrl: string | null;
    techStack: string[];
    repos: { owner: string; name: string }[];
  };
  activeTag: string | null;
}) {
  const owner = project.repos[0]?.owner;
  // The filtered technology first, so it's visible even when the list is cut short.
  const tags = activeTag
    ? [activeTag, ...project.techStack.filter((name) => name !== activeTag)]
    : project.techStack;
  const shown = tags.slice(0, MAX_TAGS);
  const more = tags.length - shown.length;
  return (
    <Link href={`/projects/${project.slug}`} className="panel project-card group">
      <div className="flex items-start gap-4">
        <ProjectLogo logoUrl={project.logoUrl} owner={owner} name={project.name} size={52} />
        <div className="min-w-0 flex-1">
          <h2 className="m-0 truncate text-lg leading-snug font-semibold">{project.name}</h2>
          {owner && (
            <p className="m-0 mt-0.5 truncate font-mono text-xs text-(color:--dim)">
              github.com/{owner}
            </p>
          )}
        </div>
      </div>
      <p className="m-0 line-clamp-3 text-sm leading-relaxed text-(color:--muted)">
        {excerpt(project.description)}
      </p>
      {shown.length > 0 && (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {shown.map((name) => (
            <li
              key={name}
              className={`rounded-md border px-2 py-0.5 font-mono text-[11px] ${
                name === activeTag
                  ? "border-(color:--ice)/50 bg-(color:--ice-soft) text-(color:--text)"
                  : "border-(color:--border-strong) text-(color:--muted)"
              }`}
            >
              {name}
            </li>
          ))}
          {more > 0 && (
            <li className="px-1 py-0.5 font-mono text-[11px] text-(color:--dim)">+{more}</li>
          )}
        </ul>
      )}
      <div className="mt-auto flex items-center gap-4 border-t border-(color:--panel-border) pt-4 font-mono text-xs text-(color:--dim)">
        <span className="inline-flex items-center gap-1.5">
          <Icon name="repo" size={13} />
          {project.repos.length} {project.repos.length === 1 ? "repo" : "repos"}
        </span>
        <span>{project.license}</span>
        <span className="ml-auto inline-flex items-center gap-1 font-sans text-sm font-medium text-(color:--ice)">
          View project
          <span
            aria-hidden="true"
            className="transition-transform duration-200 group-hover:translate-x-0.5"
          >
            →
          </span>
        </span>
      </div>
    </Link>
  );
}
