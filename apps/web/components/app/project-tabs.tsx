import Link from "next/link";
import { Icon } from "@/components/landing/icon";
import { StatusBadge } from "@/components/projects/status-badge";
import type { ProjectStatusName } from "@/lib/projects";

/**
 * The header of a maintainer's project workspace. The overview (/dashboard/projects/[slug], once
 * approved) and the application (/projects/[slug]/manage) are two pages, but these tabs make
 * them one place.
 */
export function ProjectWorkspaceHeader({
  project,
  active,
  actions,
}: {
  project: { slug: string; name: string; status: ProjectStatusName };
  active: "overview" | "edit";
  actions?: React.ReactNode;
}) {
  const tabs = [
    ...(project.status === "APPROVED"
      ? [
          {
            key: "overview",
            href: `/dashboard/projects/${project.slug}`,
            label: "Overview",
            icon: "chart" as const,
          },
        ]
      : []),
    {
      key: "edit",
      href: `/projects/${project.slug}/manage`,
      label: project.status === "APPROVED" ? "Repos & details" : "Application",
      icon: "repo" as const,
    },
  ];
  return (
    <div className="mb-6">
      <p className="kicker mb-2 font-mono text-xs tracking-[.14em] text-(color:--ice) uppercase">
        Your project
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <h1 className="m-0 text-[28px] leading-tight font-semibold tracking-tight break-words sm:text-[34px]">
          {project.name}
        </h1>
        <StatusBadge status={project.status} />
        {actions && (
          <div className="ml-auto flex flex-wrap gap-2">{actions}</div>
        )}
      </div>
      <nav
        aria-label="Project"
        className="mt-5 flex flex-wrap items-center gap-1 border-b border-(color:--panel-border)"
      >
        {tabs.map((tab) => (
          <Link
            key={tab.key}
            href={tab.href}
            aria-current={tab.key === active ? "page" : undefined}
            className={`-mb-px inline-flex items-center gap-2 border-b-2 px-3.5 py-2.5 text-sm font-medium transition-colors ${
              tab.key === active
                ? "border-(color:--ice) text-(color:--text)"
                : "border-transparent text-(color:--muted) hover:text-(color:--text)"
            }`}
          >
            <Icon name={tab.icon} size={14} />
            {tab.label}
          </Link>
        ))}
        <Link
          href={`/projects/${project.slug}`}
          className="-mb-px ml-auto inline-flex items-center gap-1.5 border-b-2 border-transparent px-3 py-2.5 text-sm text-(color:--ice) hover:underline"
        >
          Public page ↗
        </Link>
      </nav>
    </div>
  );
}
