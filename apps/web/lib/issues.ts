import type { Prisma, PrLevel } from "@repo/db";
import { COUNTED_REPO_WHERE, LIVE_PROJECT_WHERE } from "@repo/db/project-follows";
import { LEVEL_NAMES, type ScoringRules } from "@repo/scoring";

/**
 * Shared Prisma filter for live, approved, non-removed repositories actively tracked
 * in a given season. Reused by contributor recommendations and followed-project issues.
 */
export function activeProgramRepoWhere(
  seasonId: string,
  projectFilter?: Prisma.ProjectWhereInput,
): Prisma.ProjectRepoWhereInput {
  return {
    ...COUNTED_REPO_WHERE,
    trackingStatus: "ACTIVE",
    project: {
      seasonId,
      ...LIVE_PROJECT_WHERE,
      ...projectFilter,
    },
  };
}

export const PROGRAM_ISSUE_SELECT = {
  id: true,
  number: true,
  title: true,
  url: true,
  level: true,
  labels: true,
  assigneeCount: true,
  githubCreatedAt: true,
  repo: {
    select: {
      owner: true,
      name: true,
      project: {
        select: {
          slug: true,
          name: true,
        },
      },
    },
  },
} satisfies Prisma.ProgramIssueSelect;

export type SelectedProgramIssue = {
  id: string;
  number: number;
  title: string;
  url: string;
  level: PrLevel | null;
  labels: string[];
  assigneeCount: number;
  githubCreatedAt: Date;
  repo: {
    owner: string;
    name: string;
    project: {
      slug: string;
      name: string;
    };
  };
};

export type DashboardIssueItem = {
  id: string;
  number: number;
  title: string;
  url: string;
  level: PrLevel | null;
  levelName: string | null;
  points: number | null;
  assigneeCount: number;
  repo: string;
  project: {
    slug: string;
    name: string;
  };
  openedAt: Date;
};

/** Normalizes an external issue URL, returning null for unsupported protocols. */
export function safeExternalIssueUrl(rawUrl: string): string | null {
  try {
    const parsed = new URL(rawUrl);
    return parsed.protocol === "https:" || parsed.protocol === "http:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function presentProgramIssue(
  issue: SelectedProgramIssue,
  rules: ScoringRules,
): DashboardIssueItem {
  return {
    id: issue.id,
    number: issue.number,
    title: issue.title,
    url: issue.url,
    level: issue.level,
    levelName: issue.level ? LEVEL_NAMES[issue.level] : null,
    points: issue.level ? rules.points.levels[issue.level] : null,
    assigneeCount: issue.assigneeCount,
    repo: `${issue.repo.owner}/${issue.repo.name}`,
    project: issue.repo.project,
    openedAt: issue.githubCreatedAt,
  };
}
