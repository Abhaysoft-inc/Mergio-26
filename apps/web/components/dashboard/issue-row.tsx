import Link from "next/link";
import { safeExternalIssueUrl, type DashboardIssueItem } from "../../lib/issues";

/** One open program issue row shared by recommended and followed-project issue lists. */
export function IssueRow({ issue }: { issue: DashboardIssueItem }) {
  const safeUrl = safeExternalIssueUrl(issue.url);

  return (
    <li className="flex flex-wrap items-start justify-between gap-3 border-b border-(color:--border) py-3.5 first:pt-0 last:border-b-0 last:pb-0">
      <div className="min-w-0 flex-1">
        {safeUrl ? (
          <a
            href={safeUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="font-medium break-words hover:text-(color:--ice)"
          >
            {issue.title}
          </a>
        ) : (
          <span className="font-medium break-words">{issue.title}</span>
        )}
        <p className="mt-0.5 font-mono text-xs text-(color:--dim)">
          {issue.repo}#{issue.number} ·{" "}
          <Link href={`/projects/${issue.project.slug}`} className="hover:text-(color:--ice)">
            {issue.project.name}
          </Link>
          {issue.assigneeCount > 0 ? " · Assigned" : ""}
        </p>
      </div>
      {issue.levelName && (
        <span className="font-mono text-xs whitespace-nowrap text-(color:--muted)">
          {issue.levelName}
          {issue.points !== null ? ` · ${issue.points} pts` : ""}
        </span>
      )}
    </li>
  );
}
