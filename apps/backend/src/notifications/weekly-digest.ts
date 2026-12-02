import { randomUUID } from "node:crypto";
import { Prisma, prisma, type PrLevel } from "@repo/db";
import { escapeHtml } from "@repo/db/email";
import { withUnsubscribeFooter } from "@repo/db/notifications";
import { COUNTED_REPO_WHERE, LIVE_PROJECT_WHERE } from "@repo/db/project-follows";
import { resolveAppBaseUrl, resolveUnsubscribeBaseUrl } from "@repo/db/unsubscribe";
import {
  DAY_MS,
  HOUR_MS,
  LEVEL_NAMES,
  addDays,
  boardPhase,
  istDay,
  istDayStart,
  istWeekStart,
  resolveRules,
  type SeasonBoardState,
} from "@repo/scoring";
import { boardRowsSql } from "@repo/scoring/server";

export const WEEKLY_DIGEST_CATEGORY = "weekly-digest" as const;
export const WEEKLY_DIGEST_IST_HOUR = 8;
export const WEEKLY_DIGEST_LEASE_MS = 10 * 60_000;
const DIGEST_COMPLETION_TTL_MS = 14 * DAY_MS;
const MAX_ISSUES_PER_PROJECT = 5;
const MAX_ISSUES_PER_EMAIL = 12;
const EMAIL_INSERT_BATCH_SIZE = 200;

export type IstWeekWindow = {
  weekKey: string;
  startDay: string;
  endDay: string;
  weekStart: Date;
  weekEnd: Date;
};

export type WeeklyDigestSeason = SeasonBoardState & {
  id: string;
  slug: string;
  name: string;
  scoringRules: unknown;
  codingStartsAt: Date | null;
};

export type WeeklyDigestRecipient = {
  id: string;
  email: string;
  name: string;
  bannedAt: Date | null;
};

export type WeeklyDigestIssueRow = {
  id: string;
  number: number;
  title: string;
  url: string;
  level: PrLevel | null;
  assigneeCount: number;
  githubCreatedAt: Date;
  repo: {
    owner: string;
    name: string;
    projectId: string;
    project: {
      id: string;
      slug: string;
      name: string;
    };
  };
};

export type RankStanding = {
  rank: number;
  points: number;
};

export type OverallRankMap = {
  byUserId: Map<string, RankStanding>;
  rankedContributors: number;
};

export type WeeklyDigestClaimTx = {
  $executeRaw: (query: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
  verification: {
    findFirst: (args: {
      where: { identifier: string };
      select: { id: true; value: true; expiresAt: true };
    }) => Promise<{ id: string; value: string; expiresAt: Date } | null>;
    create: (args: {
      data: { id: string; identifier: string; value: string; expiresAt: Date };
      select: { id: true };
    }) => Promise<{ id: string }>;
    updateMany: (args: {
      where: Prisma.VerificationWhereInput;
      data: { value?: string; expiresAt?: Date };
    }) => Promise<{ count: number }>;
  };
};

export type WeeklyDigestDb = WeeklyDigestClaimTx & {
  $transaction?: <T>(fn: (tx: WeeklyDigestClaimTx) => Promise<T>) => Promise<T>;
  season: {
    findFirst: (args: {
      where: { isActive: boolean };
      orderBy: { createdAt: "desc" };
      select: Record<string, true>;
    }) => Promise<WeeklyDigestSeason | null>;
  };
  user: {
    findMany: (args: {
      where: Prisma.UserWhereInput;
      select: { id: true; email: true; name: true; bannedAt: true };
    }) => Promise<WeeklyDigestRecipient[]>;
  };
  notificationPreference: {
    findMany: (args: {
      where: { category: string; userId: { in: string[] } };
      select: { userId: true; emailEnabled: true };
    }) => Promise<Array<{ userId: string; emailEnabled: boolean }>>;
  };
  scoreEvent: {
    groupBy: (args: {
      by: ["userId"];
      where: Prisma.ScoreEventWhereInput;
      _sum: { points: true };
    }) => Promise<Array<{ userId: string; _sum: { points: number | null } }>>;
  };
  leaderboardSnapshotEntry: {
    findMany: (args: {
      where: { snapshotId: string; board: string };
      select: { entityId: true; rank: true; points: true };
    }) => Promise<Array<{ entityId: string; rank: number; points: number }>>;
  };
  projectFollow: {
    findMany: (args: {
      where: {
        userId: { in: string[] };
        project: Prisma.ProjectWhereInput;
      };
      orderBy: Array<Record<string, "asc" | "desc">>;
      select: { userId: true; projectId: true };
    }) => Promise<Array<{ userId: string; projectId: string }>>;
  };
  programIssue: {
    findMany: (args: {
      where: Prisma.ProgramIssueWhereInput;
      orderBy: Array<Record<string, "asc" | "desc">>;
      select: {
        id: true;
        number: true;
        title: true;
        url: true;
        level: true;
        assigneeCount: true;
        githubCreatedAt: true;
        repo: {
          select: {
            owner: true;
            name: true;
            projectId: true;
            project: { select: { id: true; slug: true; name: true } };
          };
        };
      };
    }) => Promise<WeeklyDigestIssueRow[]>;
  };
  emailOutbox: {
    createMany: (args: {
      data: Prisma.EmailOutboxCreateManyInput[];
      skipDuplicates?: boolean;
    }) => Promise<{ count: number }>;
  };
  emailSuppression?: {
    findMany: (args: {
      where: { email: { in: string[] } };
      select: { email: true };
    }) => Promise<Array<{ email: string }>>;
  };
};

export type WeeklyDigestDependencies = {
  db?: WeeklyDigestDb;
  loadLiveOverallRanks?: (seasonId: string, now: Date) => Promise<OverallRankMap>;
  baseUrl?: string;
  unsubscribeBaseUrl?: string;
  unsubscribeSecret?: string;
  leaseMs?: number;
};

export type WeeklyDigestRunSummary = {
  weekKey: string;
  status:
    | "not_due"
    | "already_completed"
    | "in_progress"
    | "skipped_no_active_season"
    | "skipped_before_coding_start"
    | "skipped_outside_season"
    | "completed";
  recovered: boolean;
  candidates: number;
  muted: number;
  skippedEmpty: number;
  queued: number;
};

/**
 * Whether the current IST week's digest window has reached Monday 08:00 IST.
 * Remains due from Monday 08:00 IST through Sunday 23:59:59 IST so Monday worker outages
 * still recover Tuesday–Sunday for the same completed reporting week; the Verification
 * completion marker ensures a completed week never sends twice.
 */
export function isWeeklyDigestDue(now: Date): boolean {
  const dueAtMs = istWeekStart(now).getTime() + WEEKLY_DIGEST_IST_HOUR * HOUR_MS;
  return now.getTime() >= dueAtMs;
}

/**
 * Computes the previous completed Monday–Sunday IST week relative to `now`.
 * Example: for Monday 2026-12-07 08:00 IST, returns weekStart = 2026-11-30 00:00 IST
 * and weekEnd = 2026-12-07 00:00 IST (covering Nov 30 through Dec 6 IST).
 */
export function previousIstWeekWindow(now: Date): IstWeekWindow {
  const weekEnd = istWeekStart(now);
  const currentWeekMonday = istDay(weekEnd);
  const startDay = addDays(currentWeekMonday, -7);
  const endDay = addDays(currentWeekMonday, -1);
  const weekStart = istDayStart(startDay);
  return {
    weekKey: startDay,
    startDay,
    endDay,
    weekStart,
    weekEnd,
  };
}

export function weeklyDigestVerificationId(weekKey: string): string {
  return `mergio:weekly-digest:${weekKey}`;
}

export function weeklyDigestDedupeKey(weekKey: string): string {
  return `weekly-digest:${weekKey}`;
}

/** Validates an external URL so unsafe protocols (e.g. javascript:, data:) are never rendered. */
export function sanitizeExternalUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

async function runClaimTx<T>(
  db: WeeklyDigestDb,
  fn: (tx: WeeklyDigestClaimTx) => Promise<T>,
): Promise<T> {
  if (typeof db.$transaction === "function") {
    return db.$transaction(fn);
  }
  return fn(db);
}

type ClaimOutcome =
  | { claimed: true; verificationId: string; recovered: boolean }
  | { claimed: false; reason: "already_completed" | "in_progress" };

async function acquireWeeklyDigestClaim(
  db: WeeklyDigestDb,
  identifier: string,
  runId: string,
  now: Date,
  leaseMs: number,
): Promise<ClaimOutcome> {
  const leaseValue = `in-progress:${runId}`;
  const leaseExpiresAt = new Date(now.getTime() + leaseMs);

  return runClaimTx(db, async (tx) => {
    // Serialize claim checks across workers and recover expired leases if a previous run crashed.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mergio:weekly-digest'))`;

    const existing = await tx.verification.findFirst({
      where: { identifier },
      select: { id: true, value: true, expiresAt: true },
    });

    if (existing) {
      if (existing.value === "completed") {
        return { claimed: false, reason: "already_completed" };
      }
      if (existing.expiresAt > now) {
        return { claimed: false, reason: "in_progress" };
      }
      const tookOver = await tx.verification.updateMany({
        where: {
          id: existing.id,
          value: existing.value,
          expiresAt: existing.expiresAt,
        },
        data: {
          value: leaseValue,
          expiresAt: leaseExpiresAt,
        },
      });
      if (tookOver.count === 0) {
        return { claimed: false, reason: "in_progress" };
      }
      return { claimed: true, verificationId: existing.id, recovered: true };
    }

    const created = await tx.verification.create({
      data: {
        id: randomUUID(),
        identifier,
        value: leaseValue,
        expiresAt: leaseExpiresAt,
      },
      select: { id: true },
    });
    return { claimed: true, verificationId: created.id, recovered: false };
  });
}

async function completeWeeklyDigestClaim(
  db: WeeklyDigestDb,
  verificationId: string,
  runId: string,
  now: Date,
): Promise<void> {
  const completedExpiresAt = new Date(now.getTime() + DIGEST_COMPLETION_TTL_MS);
  await runClaimTx(db, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mergio:weekly-digest'))`;
    await tx.verification.updateMany({
      where: { id: verificationId, value: `in-progress:${runId}` },
      data: { value: "completed", expiresAt: completedExpiresAt },
    });
  });
}

async function releaseWeeklyDigestLease(
  db: WeeklyDigestDb,
  verificationId: string,
  runId: string,
  now: Date,
): Promise<void> {
  try {
    await runClaimTx(db, async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('mergio:weekly-digest'))`;
      await tx.verification.updateMany({
        where: { id: verificationId, value: `in-progress:${runId}` },
        data: { expiresAt: now },
      });
    });
  } catch {
    // Best-effort lease release; the lease expiry guarantees recovery even if DB failed.
  }
}

async function defaultLoadLiveOverallRanks(
  seasonId: string,
  now: Date,
): Promise<OverallRankMap> {
  const rows = await boardRowsSql(seasonId, { family: "overall" }, now);
  return {
    byUserId: new Map(rows.map((row) => [row.id, { rank: row.rank, points: row.points }])),
    rankedContributors: rows.length,
  };
}

async function loadOverallStandingMap(
  season: WeeklyDigestSeason,
  now: Date,
  db: WeeklyDigestDb,
  loadLiveOverallRanks: (seasonId: string, now: Date) => Promise<OverallRankMap>,
): Promise<OverallRankMap> {
  const phase = boardPhase(season);
  if (phase.phase === "live") {
    return loadLiveOverallRanks(season.id, now);
  }
  const entries = await db.leaderboardSnapshotEntry.findMany({
    where: { snapshotId: phase.snapshotId, board: "overall" },
    select: { entityId: true, rank: true, points: true },
  });
  return {
    byUserId: new Map(
      entries.map((entry) => [entry.entityId, { rank: entry.rank, points: entry.points }]),
    ),
    rankedContributors: entries.length,
  };
}

function firstNameOf(name: string | null | undefined): string {
  return name?.trim().split(/\s+/)[0] || "there";
}

function formatWeekRangeLabel(window: IstWeekWindow): string {
  const fmt = new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    month: "short",
    day: "numeric",
  });
  const startLabel = fmt.format(window.weekStart);
  const endLabel = fmt.format(istDayStart(window.endDay));
  return `${startLabel} – ${endLabel} IST`;
}

export type RecipientDigestPayload = {
  firstName: string;
  seasonName: string;
  weekLabel: string;
  rank: number | null;
  rankedContributors: number;
  totalPoints: number;
  weeklyPoints: number;
  issues: WeeklyDigestIssueRow[];
  extraIssueCount: number;
  pointsPerLevel: Record<PrLevel, number>;
  appBaseUrl: string;
};

/**
 * Renders both plain-text and HTML-escaped bodies for one user's weekly digest email.
 * All dynamic names, titles, repos, and external URLs are escaped or protocol-checked.
 */
export function renderWeeklyDigestEmail(payload: RecipientDigestPayload): {
  subject: string;
  text: string;
  html: string;
} {
  const subject = `${payload.seasonName} weekly digest (${payload.weekLabel})`;
  const dashboardUrl = `${payload.appBaseUrl}/dashboard`;
  const rankText =
    payload.rank !== null
      ? `#${payload.rank} of ${payload.rankedContributors} ranked contributors`
      : "Unranked yet";
  const weeklySummary =
    payload.weeklyPoints > 0 ? ` (+${payload.weeklyPoints} pts this week)` : "";

  const textLines: string[] = [
    `Hi ${payload.firstName},`,
    "",
    `Here is your ${payload.seasonName} summary for ${payload.weekLabel}:`,
    "",
    `Current rank: ${rankText}`,
    `Total points: ${payload.totalPoints} pts${weeklySummary}`,
  ];

  if (payload.issues.length > 0) {
    textLines.push("", "New open issues in projects you follow:");
    for (const issue of payload.issues) {
      const levelName = issue.level ? LEVEL_NAMES[issue.level] : null;
      const pts = issue.level ? payload.pointsPerLevel[issue.level] : null;
      const levelTag = levelName && pts !== null ? ` [${levelName} · ${pts} pts]` : "";
      const assignedTag = issue.assigneeCount > 0 ? " (Assigned)" : "";
      const safeIssueUrl = sanitizeExternalUrl(issue.url);
      const linkSuffix = safeIssueUrl ? ` — ${safeIssueUrl}` : "";
      textLines.push(
        `- ${issue.repo.project.name}: ${issue.repo.owner}/${issue.repo.name}#${issue.number} ${issue.title}${levelTag}${assignedTag}${linkSuffix}`,
      );
    }
    if (payload.extraIssueCount > 0) {
      textLines.push(`...and ${payload.extraIssueCount} more new open issues on your dashboard.`);
    }
  }

  textLines.push("", `Open your dashboard: ${dashboardUrl}`, "", "The Mergio team");

  const htmlParts: string[] = [
    `<div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:15px;line-height:1.6;color:#0e1726;max-width:600px">`,
    `<p style="margin:0 0 12px">Hi ${escapeHtml(payload.firstName)},</p>`,
    `<p style="margin:0 0 16px">Here is your <strong>${escapeHtml(payload.seasonName)}</strong> summary for ${escapeHtml(payload.weekLabel)}:</p>`,
    `<div style="margin:0 0 18px;padding:14px 16px;border:1px solid #cbd5e1;border-radius:10px;background:#f8fafc">`,
    `<p style="margin:0 0 6px"><strong>Current rank:</strong> ${escapeHtml(rankText)}</p>`,
    `<p style="margin:0"><strong>Total points:</strong> ${payload.totalPoints} pts${escapeHtml(weeklySummary)}</p>`,
    `</div>`,
  ];

  if (payload.issues.length > 0) {
    htmlParts.push(
      `<h3 style="margin:0 0 10px;font-size:15px;color:#0e1726">New open issues in projects you follow</h3>`,
      `<ul style="margin:0 0 16px;padding-left:18px">`,
    );
    for (const issue of payload.issues) {
      const safeIssueUrl = sanitizeExternalUrl(issue.url);
      const projectUrl = sanitizeExternalUrl(
        `${payload.appBaseUrl}/projects/${encodeURIComponent(issue.repo.project.slug)}`,
      );
      const titleHtml = safeIssueUrl
        ? `<a href="${escapeHtml(safeIssueUrl)}" style="color:#0f4c81;text-decoration:none;font-weight:600">${escapeHtml(issue.title)}</a>`
        : `<strong>${escapeHtml(issue.title)}</strong>`;
      const projectHtml = projectUrl
        ? `<a href="${escapeHtml(projectUrl)}" style="color:#475569;text-decoration:underline">${escapeHtml(issue.repo.project.name)}</a>`
        : escapeHtml(issue.repo.project.name);
      const levelName = issue.level ? LEVEL_NAMES[issue.level] : null;
      const pts = issue.level ? payload.pointsPerLevel[issue.level] : null;
      const metaParts = [
        `${escapeHtml(issue.repo.owner)}/${escapeHtml(issue.repo.name)}#${issue.number}`,
        projectHtml,
        ...(levelName && pts !== null ? [`${escapeHtml(levelName)} (${pts} pts)`] : []),
        ...(issue.assigneeCount > 0 ? ["Assigned"] : []),
      ];
      htmlParts.push(
        `<li style="margin:0 0 10px">${titleHtml}<div style="font-size:13px;color:#475569">${metaParts.join(" · ")}</div></li>`,
      );
    }
    htmlParts.push(`</ul>`);
    if (payload.extraIssueCount > 0) {
      htmlParts.push(
        `<p style="margin:0 0 16px;font-size:13px;color:#475569">…and ${payload.extraIssueCount} more new open issues on your dashboard.</p>`,
      );
    }
  }

  const safeDashboardUrl = sanitizeExternalUrl(dashboardUrl) ?? "https://mergio.in/dashboard";
  htmlParts.push(
    `<p style="margin:0 0 20px"><a href="${escapeHtml(safeDashboardUrl)}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#0e1726;color:#fff;text-decoration:none;font-weight:600">Open dashboard</a></p>`,
    `<p style="margin:0;color:#5d6a7c">The Mergio team</p>`,
    `</div>`,
  );

  return {
    subject,
    text: textLines.join("\n"),
    html: htmlParts.join(""),
  };
}

function selectRecipientIssues(
  followedProjectIds: string[],
  issuesByProjectId: Map<string, WeeklyDigestIssueRow[]>,
): { selected: WeeklyDigestIssueRow[]; extraCount: number } {
  const candidates: WeeklyDigestIssueRow[] = [];
  for (const projectId of followedProjectIds) {
    const projectIssues = issuesByProjectId.get(projectId) ?? [];
    candidates.push(...projectIssues.slice(0, MAX_ISSUES_PER_PROJECT));
  }
  candidates.sort(
    (a, b) =>
      Number(a.assigneeCount > 0) - Number(b.assigneeCount > 0) ||
      b.githubCreatedAt.getTime() - a.githubCreatedAt.getTime() ||
      a.id.localeCompare(b.id),
  );
  const selected = candidates.slice(0, MAX_ISSUES_PER_EMAIL);
  return {
    selected,
    extraCount: Math.max(0, candidates.length - selected.length),
  };
}

/**
 * Generates and enqueues the Monday 08:00 IST weekly digest for the previous completed
 * Mon–Sun IST week. Safe across restarts and concurrent workers via an advisory-locked
 * Verification lease (`in-progress:<runId>`) that transitions to `completed` only after
 * all EmailOutbox batches are queued idempotently (`dedupeKey: weekly-digest:<weekKey>`).
 */
export async function processWeeklyDigest(
  now = new Date(),
  options: WeeklyDigestDependencies & { force?: boolean } = {},
): Promise<WeeklyDigestRunSummary> {
  const db = options.db ?? (prisma as unknown as WeeklyDigestDb);
  const loadLiveOverallRanks = options.loadLiveOverallRanks ?? defaultLoadLiveOverallRanks;
  const leaseMs = options.leaseMs ?? WEEKLY_DIGEST_LEASE_MS;
  const window = previousIstWeekWindow(now);

  if (!options.force && !isWeeklyDigestDue(now)) {
    return {
      weekKey: window.weekKey,
      status: "not_due",
      recovered: false,
      candidates: 0,
      muted: 0,
      skippedEmpty: 0,
      queued: 0,
    };
  }

  const identifier = weeklyDigestVerificationId(window.weekKey);
  const runId = randomUUID();
  const claim = await acquireWeeklyDigestClaim(db, identifier, runId, now, leaseMs);

  if (!claim.claimed) {
    return {
      weekKey: window.weekKey,
      status: claim.reason,
      recovered: false,
      candidates: 0,
      muted: 0,
      skippedEmpty: 0,
      queued: 0,
    };
  }

  try {
    const season = await db.season.findFirst({
      where: { isActive: true },
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        slug: true,
        name: true,
        scoringRules: true,
        codingStartsAt: true,
        codingEndsAt: true,
        leaderboardFrozenAt: true,
        leaderboardAutoFreeze: true,
        freezeSnapshotId: true,
        finalizedAt: true,
        finalSnapshotId: true,
      },
    });

    if (!season) {
      // Do not mark the reporting week completed: an active season may start later this week.
      await releaseWeeklyDigestLease(db, claim.verificationId, runId, now);
      return {
        weekKey: window.weekKey,
        status: "skipped_no_active_season",
        recovered: claim.recovered,
        candidates: 0,
        muted: 0,
        skippedEmpty: 0,
        queued: 0,
      };
    }

    const beforeCodingStart =
      season.codingStartsAt !== null && window.weekEnd <= season.codingStartsAt;
    if (beforeCodingStart) {
      // Coding start may be adjusted or a new active season chosen later in the same week.
      await releaseWeeklyDigestLease(db, claim.verificationId, runId, now);
      return {
        weekKey: window.weekKey,
        status: "skipped_before_coding_start",
        recovered: claim.recovered,
        candidates: 0,
        muted: 0,
        skippedEmpty: 0,
        queued: 0,
      };
    }

    const outsideEnd =
      season.codingEndsAt !== null &&
      window.weekStart > new Date(season.codingEndsAt.getTime() + 7 * DAY_MS);

    if (outsideEnd) {
      await completeWeeklyDigestClaim(db, claim.verificationId, runId, now);
      return {
        weekKey: window.weekKey,
        status: "skipped_outside_season",
        recovered: claim.recovered,
        candidates: 0,
        muted: 0,
        skippedEmpty: 0,
        queued: 0,
      };
    }

    const rawCandidates = await db.user.findMany({
      where: {
        bannedAt: null,
        OR: [
          { registrations: { some: { role: "CONTRIBUTOR", status: "APPROVED" } } },
          {
            projectFollows: {
              some: { project: { seasonId: season.id, ...LIVE_PROJECT_WHERE } },
            },
          },
          { scoreEvents: { some: { seasonId: season.id, effectiveAt: { lte: now } } } },
        ],
      },
      select: { id: true, email: true, name: true, bannedAt: true },
    });

    const candidates = rawCandidates.filter(
      (user) => user.bannedAt === null && user.email.trim().length > 0,
    );

    if (candidates.length === 0) {
      await completeWeeklyDigestClaim(db, claim.verificationId, runId, now);
      return {
        weekKey: window.weekKey,
        status: "completed",
        recovered: claim.recovered,
        candidates: 0,
        muted: 0,
        skippedEmpty: 0,
        queued: 0,
      };
    }

    const candidateIds = candidates.map((user) => user.id);
    const [prefs, suppressedRows] = await Promise.all([
      db.notificationPreference.findMany({
        where: {
          category: WEEKLY_DIGEST_CATEGORY,
          userId: { in: candidateIds },
        },
        select: { userId: true, emailEnabled: true },
      }),
      typeof db.emailSuppression?.findMany === "function"
        ? db.emailSuppression.findMany({
            where: { email: { in: candidates.map((user) => user.email.toLowerCase()) } },
            select: { email: true },
          })
        : Promise.resolve([]),
    ]);
    const mutedIds = new Set(
      prefs.filter((pref) => !pref.emailEnabled).map((pref) => pref.userId),
    );
    const suppressedEmails = new Set(suppressedRows.map((row) => row.email.toLowerCase()));
    const eligibleUsers = candidates.filter(
      (user) => !mutedIds.has(user.id) && !suppressedEmails.has(user.email.toLowerCase()),
    );

    if (eligibleUsers.length === 0) {
      await completeWeeklyDigestClaim(db, claim.verificationId, runId, now);
      return {
        weekKey: window.weekKey,
        status: "completed",
        recovered: claim.recovered,
        candidates: candidates.length,
        muted: mutedIds.size,
        skippedEmpty: 0,
        queued: 0,
      };
    }

    const eligibleIds = eligibleUsers.map((user) => user.id);
    const [overallRanks, totalPointRows, weeklyPointRows, followRows] = await Promise.all([
      loadOverallStandingMap(season, now, db, loadLiveOverallRanks),
      db.scoreEvent.groupBy({
        by: ["userId"],
        where: { seasonId: season.id, userId: { in: eligibleIds }, effectiveAt: { lte: now } },
        _sum: { points: true },
      }),
      db.scoreEvent.groupBy({
        by: ["userId"],
        where: {
          seasonId: season.id,
          userId: { in: eligibleIds },
          effectiveAt: { gte: window.weekStart, lt: window.weekEnd },
        },
        _sum: { points: true },
      }),
      db.projectFollow.findMany({
        where: {
          userId: { in: eligibleIds },
          project: { seasonId: season.id, ...LIVE_PROJECT_WHERE },
        },
        orderBy: [{ createdAt: "desc" }, { projectId: "asc" }],
        select: { userId: true, projectId: true },
      }),
    ]);

    const totalPointsByUser = new Map(
      totalPointRows.map((row) => [row.userId, row._sum.points ?? 0]),
    );
    const weeklyPointsByUser = new Map(
      weeklyPointRows.map((row) => [row.userId, row._sum.points ?? 0]),
    );

    const followedProjectsByUser = new Map<string, string[]>();
    const allFollowedProjectIds = new Set<string>();
    for (const follow of followRows) {
      const list = followedProjectsByUser.get(follow.userId) ?? [];
      list.push(follow.projectId);
      followedProjectsByUser.set(follow.userId, list);
      allFollowedProjectIds.add(follow.projectId);
    }

    const newIssueRows =
      allFollowedProjectIds.size > 0
        ? await db.programIssue.findMany({
            where: {
              state: "OPEN",
              githubCreatedAt: { gte: window.weekStart, lt: window.weekEnd },
              repo: {
                ...COUNTED_REPO_WHERE,
                trackingStatus: "ACTIVE",
                project: {
                  id: { in: [...allFollowedProjectIds] },
                  seasonId: season.id,
                  ...LIVE_PROJECT_WHERE,
                },
              },
            },
            orderBy: [
              { assigneeCount: "asc" },
              { githubCreatedAt: "desc" },
              { id: "asc" },
            ],
            select: {
              id: true,
              number: true,
              title: true,
              url: true,
              level: true,
              assigneeCount: true,
              githubCreatedAt: true,
              repo: {
                select: {
                  owner: true,
                  name: true,
                  projectId: true,
                  project: { select: { id: true, slug: true, name: true } },
                },
              },
            },
          })
        : [];

    const issuesByProjectId = new Map<string, WeeklyDigestIssueRow[]>();
    for (const issue of newIssueRows) {
      const list = issuesByProjectId.get(issue.repo.projectId) ?? [];
      list.push(issue);
      issuesByProjectId.set(issue.repo.projectId, list);
    }

    const appBaseUrl =
      options.baseUrl ?? resolveAppBaseUrl() ?? "https://mergio.in";
    const unsubscribeBaseUrl =
      options.unsubscribeBaseUrl ?? resolveUnsubscribeBaseUrl() ?? appBaseUrl;
    const weekLabel = formatWeekRangeLabel(window);
    const rules = resolveRules(season.scoringRules);
    const dedupeKey = weeklyDigestDedupeKey(window.weekKey);

    let skippedEmpty = 0;
    const emailRows: Prisma.EmailOutboxCreateManyInput[] = [];

    for (const user of eligibleUsers) {
      const standing = overallRanks.byUserId.get(user.id);
      const totalPoints = totalPointsByUser.get(user.id) ?? standing?.points ?? 0;
      const weeklyPoints = weeklyPointsByUser.get(user.id) ?? 0;
      const rank = standing?.rank ?? null;

      const followedProjectIds = followedProjectsByUser.get(user.id) ?? [];
      const { selected: issues, extraCount } = selectRecipientIssues(
        followedProjectIds,
        issuesByProjectId,
      );

      const hasStanding = rank !== null || totalPoints > 0 || weeklyPoints > 0;
      if (!hasStanding && issues.length === 0) {
        skippedEmpty += 1;
        continue;
      }

      const rendered = renderWeeklyDigestEmail({
        firstName: firstNameOf(user.name),
        seasonName: season.name,
        weekLabel,
        rank,
        rankedContributors: overallRanks.rankedContributors,
        totalPoints,
        weeklyPoints,
        issues,
        extraIssueCount: extraCount,
        pointsPerLevel: rules.points.levels,
        appBaseUrl,
      });

      const withFooter = withUnsubscribeFooter({
        userId: user.id,
        category: WEEKLY_DIGEST_CATEGORY,
        text: rendered.text,
        html: rendered.html,
        baseUrl: unsubscribeBaseUrl,
        secret: options.unsubscribeSecret,
      });

      emailRows.push({
        toEmail: user.email,
        toUserId: user.id,
        category: WEEKLY_DIGEST_CATEGORY,
        kind: "BULK",
        unsubscribeUrl: withFooter.unsubscribeUrl,
        subject: rendered.subject,
        text: withFooter.text,
        html: withFooter.html,
        dedupeKey,
      });
    }

    // Chunk inserts with skipDuplicates so retries/recovery cannot duplicate (toUserId, weekly-digest:<weekKey>).
    let queued = 0;
    for (let i = 0; i < emailRows.length; i += EMAIL_INSERT_BATCH_SIZE) {
      const batch = emailRows.slice(i, i + EMAIL_INSERT_BATCH_SIZE);
      const inserted = await db.emailOutbox.createMany({
        data: batch,
        skipDuplicates: true,
      });
      queued += inserted.count;
    }

    await completeWeeklyDigestClaim(db, claim.verificationId, runId, now);

    return {
      weekKey: window.weekKey,
      status: "completed",
      recovered: claim.recovered,
      candidates: candidates.length,
      muted: mutedIds.size,
      skippedEmpty,
      queued,
    };
  } catch (error) {
    await releaseWeeklyDigestLease(db, claim.verificationId, runId, now);
    throw error;
  }
}

/**
 * Runs one worker tick for the weekly digest and only updates `cachedWeekKey` once the
 * week reaches a terminal completed/post-season state so transient errors, in-progress
 * leases, or temporary season-availability skips never suppress subsequent retries.
 */
export async function runWeeklyDigestTick(
  now: Date,
  lastCachedWeekKey: string | null,
  dependencies?: WeeklyDigestDependencies,
): Promise<{ cachedWeekKey: string | null; summary: WeeklyDigestRunSummary | null }> {
  if (!isWeeklyDigestDue(now)) {
    return { cachedWeekKey: lastCachedWeekKey, summary: null };
  }
  const digestWindow = previousIstWeekWindow(now);
  if (lastCachedWeekKey === digestWindow.weekKey) {
    return { cachedWeekKey: lastCachedWeekKey, summary: null };
  }
  const summary = await processWeeklyDigest(now, dependencies);
  const completed =
    summary.status === "completed" ||
    summary.status === "already_completed" ||
    summary.status === "skipped_outside_season";
  return {
    cachedWeekKey: completed ? summary.weekKey : lastCachedWeekKey,
    summary,
  };
}
