import "server-only";
import { prisma } from "@repo/db";
import { cardImage, cardPhotoSelect } from "./card-photo";
import { siteUrl } from "./email";

// Organizing Team ID cards. Organizers create codes in the console (Team); a helper signs in on
// mergio.in, enters a code at /team/join and becomes a TeamMember. Their card at /team/{login}
// (image: /api/v1/team-cards/{login}) is their proof of being on the team.

export type TeamCard = {
  name: string;
  login: string;
  image: string | null;
  /** Changes when the card photo changes; added to image URLs so caches refresh. */
  version: string;
  title: string;
  team: string | null;
  /** Four-digit team ID that looks random, fixed and unique per member. */
  number: string;
  since: Date;
};

/** "mrg 7kq4x9pd", "MRG-7KQ4-X9PD" and "7kq4-x9pd" all become "MRG-7KQ4-X9PD". */
export function normalizeTeamCode(input: string) {
  const raw = input
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .replace(/^MRG/, "");
  if (raw.length !== 8) return null;
  return `MRG-${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/** Position in join order → four digits between 1000 and 9999, without repeats (see id-card.ts). */
export function teamNumber(position: number) {
  return String(((position * 6151 + 1777) % 9000) + 1000);
}

export async function getTeamCard(login: string): Promise<TeamCard | null> {
  if (!/^[A-Za-z0-9-]{1,39}$/.test(login)) return null;
  const user = await prisma.user.findFirst({
    where: {
      githubLogin: { equals: login, mode: "insensitive" },
      bannedAt: null,
    },
    select: {
      name: true,
      githubLogin: true,
      image: true,
      cardPhoto: cardPhotoSelect,
      teamMember: { select: { title: true, team: true, createdAt: true } },
    },
  });
  if (!user?.githubLogin || !user.teamMember) return null;
  const position = await prisma.teamMember.count({
    where: { createdAt: { lte: user.teamMember.createdAt } },
  });
  return {
    name: user.name,
    login: user.githubLogin,
    ...cardImage(user.image, user.cardPhoto),
    title: user.teamMember.title,
    team: user.teamMember.team,
    number: teamNumber(position),
    since: user.teamMember.createdAt,
  };
}

export type ClaimResult =
  { ok: true; title: string } | { ok: false; error: string };

/**
 * Adds the user to the organizing team with the code's title. Uses are counted atomically, so a
 * single-use code can't be claimed twice even at the same moment. Entering the code you already
 * used is a no-op; another code updates your title.
 */
export async function claimTeamCode(
  userId: string,
  input: string,
): Promise<ClaimResult> {
  const code = normalizeTeamCode(input);
  if (!code)
    return {
      ok: false,
      error: "That doesn't look like a Mergio team code (MRG-XXXX-XXXX).",
    };

  return prisma.$transaction(async (tx) => {
    const row = await tx.teamCode.findUnique({ where: { code } });
    const now = new Date();
    if (!row || row.revokedAt)
      return {
        ok: false,
        error: "This code isn't valid. Check it with the organizers.",
      };
    if (row.expiresAt && row.expiresAt <= now)
      return {
        ok: false,
        error: "This code has expired. Ask the organizers for a new one.",
      };

    const member = await tx.teamMember.findUnique({ where: { userId } });
    if (member?.codeId === row.id) return { ok: true, title: member.title };

    const used = await tx.teamCode.updateMany({
      where: { id: row.id, revokedAt: null, uses: { lt: row.maxUses } },
      data: { uses: { increment: 1 } },
    });
    if (used.count === 0)
      return {
        ok: false,
        error:
          "This code has already been used. Ask the organizers for a new one.",
      };

    await tx.teamMember.upsert({
      where: { userId },
      create: { userId, codeId: row.id, title: row.title, team: row.team },
      update: { codeId: row.id, title: row.title, team: row.team },
    });
    return { ok: true, title: row.title };
  });
}

export const teamCardPageUrl = (login: string) =>
  `${siteUrl()}/team/${encodeURIComponent(login)}`;
/** The card image, versioned by the photo so caches refresh; add more parameters with "&". */
export const teamCardImagePath = (login: string, version: string) =>
  `/api/v1/team-cards/${encodeURIComponent(login)}?v=${version}`;
