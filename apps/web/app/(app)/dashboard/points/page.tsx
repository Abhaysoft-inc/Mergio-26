import type { Metadata } from "next";
import { redirect } from "next/navigation";
import {
  EmptyState,
  List,
  PageHeader,
  Section,
  StatTile,
} from "@/components/app/ui";
import { Chip, Pagination } from "@/components/dashboard/pr-item";
import {
  contributorLedger,
  contributorStats,
  isContributor,
} from "@/lib/contributor";
import { requireUser } from "@/lib/dal";
import { formatDate, formatDateTime, signed } from "@/lib/format";
import { activeSeason } from "@/lib/projects-server";

export const metadata: Metadata = {
  title: "Points — Mergio",
};

const KIND_LABELS = {
  AWARD: null,
  REVERSAL: "Reversal",
  ADJUSTMENT: "Adjustment",
  DISPUTE_CORRECTION: "Dispute correction",
} as const;

export default async function PointsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string | string[] }>;
}) {
  const user = await requireUser();
  if (!(await isContributor(user.id))) redirect("/dashboard");
  const rawPage = (await searchParams).page;
  const page = Math.max(
    1,
    Number.parseInt(
      (Array.isArray(rawPage) ? rawPage[0] : rawPage) ?? "1",
      10,
    ) || 1,
  );

  const season = await activeSeason();
  const [ledger, stats] = season
    ? await Promise.all([
        contributorLedger(user.id, season, { page }),
        contributorStats(user.id, season),
      ])
    : [null, null];

  return (
    <>
      <PageHeader
        title="Points"
        description="Every change to your score, with the reason. Points are never edited: a correction is a new entry."
      />

      {stats && (
        <section
          aria-label="Points summary"
          className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4"
        >
          <StatTile
            icon="chart"
            label="Total points"
            tone="ice"
            value={stats.points}
            detail={
              stats.heldPoints > 0
                ? `+${stats.heldPoints} held by the daily cap`
                : "Counted on the leaderboard"
            }
          />
          <StatTile
            icon="pr"
            label="Scored PRs"
            value={stats.pullRequests.scored}
            detail="Merged and labelled"
          />
          <StatTile
            icon="trophy"
            label="Rank"
            value={stats.rank ? `#${stats.rank}` : "—"}
            detail={
              stats.rank && stats.rankedContributors
                ? `of ${stats.rankedContributors} ranked`
                : "Score a PR to get ranked"
            }
          />
        </section>
      )}

      <Section flush title="Ledger" icon="calendar">
        {ledger && ledger.entries.length > 0 ? (
          <>
            <List>
              {ledger.entries.map((entry) => (
                <li key={entry.id} className="flex items-start gap-4">
                  <span
                    className={`mt-0.5 grid size-9 flex-none place-items-center rounded-lg font-mono text-xs font-semibold tabular-nums ${entry.points > 0 ? "bg-(color:--green)/12 text-(color:--green)" : "bg-[#E5484D]/12 text-[#E5484D]"}`}
                  >
                    {signed(entry.points)}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="m-0 flex flex-wrap items-center gap-2 font-medium">
                      {entry.description}
                      {KIND_LABELS[entry.kind] && (
                        <Chip tone="muted">{KIND_LABELS[entry.kind]}</Chip>
                      )}
                      {entry.held && <Chip tone="gold">Held</Chip>}
                    </p>
                    {entry.pullRequest && (
                      <a
                        href={entry.pullRequest.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="mt-0.5 block font-mono text-xs break-words text-(color:--dim) hover:text-(color:--ice)"
                      >
                        {entry.pullRequest.repo}#{entry.pullRequest.number}
                      </a>
                    )}
                    {entry.reason && (
                      <p className="mt-1.5 mb-0 text-sm text-(color:--muted)">
                        {entry.reason.text}
                      </p>
                    )}
                    {entry.held && (
                      <p className="mt-1.5 mb-0 text-sm text-(color:--muted)">
                        Over the daily cap, so these count from{" "}
                        {formatDateTime(entry.effectiveAt)}.
                      </p>
                    )}
                  </div>
                  <span className="flex-none font-mono text-xs whitespace-nowrap text-(color:--dim)">
                    {formatDate(entry.effectiveAt)}
                  </span>
                </li>
              ))}
            </List>
            <Pagination
              page={ledger.page}
              pages={ledger.pages}
              href={(n) =>
                n > 1 ? `/dashboard/points?page=${n}` : "/dashboard/points"
              }
            />
          </>
        ) : (
          <EmptyState animal="owl" title="No points yet">
            They appear here as soon as a merged pull request is scored.
          </EmptyState>
        )}
      </Section>
    </>
  );
}
