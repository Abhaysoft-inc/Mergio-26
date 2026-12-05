import "server-only";
import { prisma, type Role } from "@repo/db";
import { cardImage, cardPhotoSelect } from "./card-photo";
import { siteUrl } from "./email";

// Mergio ID cards: a shareable card for every registered participant (/id/{login}, image at
// /api/v1/id-cards/{login}). It shows only what the public leaderboard profile already shows:
// name, GitHub login and avatar, the matched college, and approved roles.

const ROLE_LABEL: Record<Role, string> = {
  CONTRIBUTOR: "Contributor",
  MAINTAINER: "Maintainer",
  MENTOR: "Mentor",
};
const ROLE_ORDER: Role[] = ["MAINTAINER", "MENTOR", "CONTRIBUTOR"];

export type IdCard = {
  name: string;
  login: string;
  image: string | null;
  /** Changes when the card photo changes; added to image URLs so caches refresh. */
  version: string;
  roles: string[];
  college: string | null;
  /** Four-digit participant ID, e.g. "4821": looks random, but is fixed and unique per person. */
  number: string;
  /** Primary role, for the card's colour: maintainer, then mentor, then contributor. */
  primaryRole: Role;
};

/** The card for a GitHub login, or null if nobody registered under it (or they are banned). */
export async function getIdCard(login: string): Promise<IdCard | null> {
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
      registrations: { where: { status: "APPROVED" }, select: { role: true } },
      profile: {
        select: { createdAt: true, collegeRecord: { select: { name: true } } },
      },
    },
  });
  if (!user?.githubLogin || !user.profile || user.registrations.length === 0)
    return null;

  const position = await prisma.profile.count({
    where: { createdAt: { lte: user.profile.createdAt } },
  });
  const approved = ROLE_ORDER.filter((role) =>
    user.registrations.some((r) => r.role === role),
  );
  const roles = approved.map((role) => ROLE_LABEL[role]);
  return {
    name: user.name,
    login: user.githubLogin,
    ...cardImage(user.image, user.cardPhoto),
    roles,
    college: user.profile.collegeRecord?.name ?? null,
    number: participantNumber(position),
    primaryRole: approved[0] ?? "CONTRIBUTOR",
  };
}

/**
 * Turns a sign-up position (1, 2, 3 …) into a four-digit ID between 1000 and 9999 that looks
 * random. Multiplying by 7919 (coprime with 9000) shuffles 0–8999 without repeats, so the first
 * 9000 participants all get different IDs, and a person's ID never changes.
 */
export function participantNumber(position: number) {
  return String(((position * 7919 + 4243) % 9000) + 1000);
}

export const idCardPageUrl = (login: string) =>
  `${siteUrl()}/id/${encodeURIComponent(login)}`;
/** The card image, versioned by the photo so caches refresh; add more parameters with "&". */
export const idCardImagePath = (login: string, version: string) =>
  `/api/v1/id-cards/${encodeURIComponent(login)}?v=${version}`;
