import "server-only";
import { prisma, Prisma } from "@repo/db";
import { collegeSlug, normaliseCollegeName } from "@repo/scoring";
import { enqueueJobs } from "@repo/scoring/server";
import { unstable_cache } from "next/cache";
import { activeSeason } from "./season";

// Prisma's `contains` becomes LIKE without escaping; escape LIKE's wildcards in user input.
const likeText = (text: string) => text.replace(/[\\%_]/g, "\\$&");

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

/** What people typed that matches no college yet, most common first. */
export async function unmatchedColleges(limit = 50) {
  const profiles = await prisma.profile.findMany({
    where: { collegeId: null },
    select: { college: true },
  });
  const groups = new Map<string, { normalized: string; label: string; count: number }>();
  for (const { college } of profiles) {
    const normalized = normaliseCollegeName(college);
    if (!normalized) continue;
    const group = groups.get(normalized) ?? { normalized, label: college.trim(), count: 0 };
    group.count++;
    groups.set(normalized, group);
  }
  const list = [...groups.values()].sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { total: list.length, groups: list.slice(0, limit) };
}

/**
 * Maps a spelling to a college for everyone who typed it (and anyone who types it later). Profiles
 * that already point at a college keep it.
 */
export async function mapCollegeAlias(label: string, collegeId: string, actorId: string) {
  const normalized = normaliseCollegeName(label);
  if (!normalized) return { ok: false as const, message: "That name is empty." };
  const college = await prisma.college.findUnique({ where: { id: collegeId }, select: { id: true } });
  if (!college) return { ok: false as const, message: "Pick a college from the list." };
  await prisma.collegeAlias.upsert({
    where: { normalized },
    create: { normalized, label: label.trim(), collegeId, createdById: actorId },
    update: { collegeId, label: label.trim(), createdById: actorId },
  });
  const candidates = await prisma.profile.findMany({
    where: { collegeId: null },
    select: { id: true, userId: true, college: true },
  });
  const matched = candidates.filter((profile) => normaliseCollegeName(profile.college) === normalized);
  if (matched.length > 0) {
    await prisma.profile.updateMany({
      where: { id: { in: matched.map((profile) => profile.id) } },
      data: { collegeId, collegeMatch: "ALIAS" },
    });
    await refreshLeaderboardUsers(matched.map((profile) => profile.userId));
  }
  return { ok: true as const, mapped: matched.length };
}

/** An organizer adds a college the datasets don't have. */
export async function addCollege(input: { name: string; state: string; city?: string }) {
  const name = input.name.trim();
  const state = input.state.trim();
  const city = input.city?.trim() || null;
  if (name.length < 3 || state.length < 2) return { ok: false as const, message: "Give the name and the state." };
  const base = collegeSlug(name, city);
  for (let attempt = 0; attempt < 20; attempt++) {
    const slug = attempt === 0 ? base : `${base}-${attempt + 1}`;
    try {
      const college = await prisma.college.create({
        data: { name, state, city, slug, source: "ADMIN" },
        select: optionSelect,
      });
      await prisma.collegeAlias.upsert({
        where: { normalized: normaliseCollegeName(name) },
        create: { normalized: normaliseCollegeName(name), label: name, collegeId: college.id },
        update: {},
      });
      return { ok: true as const, college };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") continue;
      throw error;
    }
  }
  return { ok: false as const, message: "Couldn't find a free slug for that name." };
}

