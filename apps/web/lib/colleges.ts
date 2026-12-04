import "server-only";
import { prisma, Prisma } from "@repo/db";
import { normaliseCollegeName } from "@repo/scoring";
import { enqueueJobs } from "@repo/scoring/server";
import { unstable_cache } from "next/cache";
import { activeSeason } from "./projects-server";
import { likeText } from "./search";

// The curated college list (F-08): AICTE and UGC institutions plus ones organizers add. A profile
// keeps what the person typed; it points at a College when they picked one from the list, or when
// an organizer mapped that spelling to a college (a CollegeAlias, a separate relationship that
// then applies to everyone who typed the same thing).

export type CollegeOption = { id: string; slug: string; name: string; state: string; city: string | null };

const optionSelect = { id: true, slug: true, name: true, state: true, city: true } as const;

const fetchCollegePage = unstable_cache(
  async (text: string, limit: number, offset: number): Promise<{ colleges: CollegeOption[]; hasMore: boolean }> => {
    const normalized = normaliseCollegeName(text);
    const where: Prisma.CollegeWhereInput =
      text.length === 0
        ? {}
        : text.length === 1
          ? { name: { startsWith: likeText(text), mode: "insensitive" } }
          : {
              OR: [
                { name: { contains: likeText(text), mode: "insensitive" } },
                { city: { contains: likeText(text), mode: "insensitive" } },
                { state: { contains: likeText(text), mode: "insensitive" } },
                ...(normalized ? [{ aliases: { some: { normalized: { contains: likeText(normalized) } } } }] : []),
              ],
            };

    const rows = await prisma.college.findMany({
      where,
      orderBy: [{ name: "asc" }],
      skip: offset,
      take: limit + 1,
      select: optionSelect,
    });
    const hasMore = rows.length > limit;
    return { colleges: hasMore ? rows.slice(0, limit) : rows, hasMore };
  },
  ["colleges-search-v1"],
  { revalidate: 3600 },
);

/** Paginated colleges matching a search (by name, city, state, or alias), cached for 1 hour. */
export async function searchColleges(
  query: string,
  { limit = 20, offset = 0 }: { limit?: number; offset?: number } = {},
): Promise<{ colleges: CollegeOption[]; hasMore: boolean }> {
  return fetchCollegePage(query.trim().toLowerCase(), limit, offset);
}

/**
 * Which college a registration points at: the one picked from the list (if its name still matches
 * what was submitted), else an organizer's alias for the typed text, else none yet.
 */
export async function resolveCollege(pickedId: string | null, typed: string) {
  if (pickedId) {
    const picked = await prisma.college.findUnique({ where: { id: pickedId }, select: optionSelect });
    if (picked && normaliseCollegeName(picked.name) === normaliseCollegeName(typed)) {
      return { collegeId: picked.id, collegeMatch: "USER" as const, college: picked.name };
    }
  }
  const alias = await prisma.collegeAlias.findUnique({
    where: { normalized: normaliseCollegeName(typed) },
    select: { collegeId: true, createdById: true, college: { select: { name: true } } },
  });
  // Every college's own name is an alias, but the first college imported with a shared name
  // ("Government Polytechnic") owns it. Typing such a name without picking from the list says
  // nothing about which one, so leave it unmatched for an organizer instead of guessing. An
  // organizer's own mapping (createdById set) is a decision, and always applies.
  const ambiguous =
    alias &&
    !alias.createdById &&
    normaliseCollegeName(alias.college.name) === normaliseCollegeName(typed) &&
    (await prisma.college.count({ where: { name: { equals: alias.college.name, mode: "insensitive" } } })) > 1;
  return alias && !ambiguous
    ? { collegeId: alias.collegeId, collegeMatch: "ALIAS" as const, college: typed }
    : { collegeId: null, collegeMatch: null, college: typed };
}

/**
 * The live leaderboards re-read these users (their college changed). Pass the colleges they left
 * too: the cache only knows a user's old college if that college's own board was built, so
 * without this the old college's total on the colleges board could keep their points.
 */
export async function refreshLeaderboardUsers(userIds: string[], previousColleges: string[] = []) {
  const season = await activeSeason();
  if (!season || userIds.length === 0) return;
  await enqueueJobs([
    ...userIds.map((id) => ({
      kind: "LEADERBOARD_REFRESH" as const,
      payload: { seasonId: season.id, kind: "user" as const, id },
    })),
    ...[...new Set(previousColleges)].map((id) => ({
      kind: "LEADERBOARD_REFRESH" as const,
      payload: { seasonId: season.id, kind: "college" as const, id },
    })),
  ]);
}

/** States that have at least one college, for the leaderboard filter (cached 1h). */
export const collegeStates = unstable_cache(
  async (): Promise<string[]> => {
    const rows = await prisma.college.findMany({ distinct: ["state"], select: { state: true }, orderBy: { state: "asc" } });
    return rows.map((row) => row.state);
  },
  ["colleges-states-v1"],
  { revalidate: 3600 },
);
