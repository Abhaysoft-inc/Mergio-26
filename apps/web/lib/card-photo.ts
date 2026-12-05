import "server-only";
import { prisma } from "@repo/db";

// The photo on someone's ID cards (participant and organizing team). By default it is their GitHub
// avatar; they can upload their own (cropped to a square JPEG in the browser) or choose initials.
// Stored in CardPhoto and only ever drawn inside the card images.

export const cardPhotoSelect = {
  select: { data: true, initials: true, updatedAt: true },
} as const;

type StoredPhoto = {
  data: Uint8Array | null;
  initials: boolean;
  updatedAt: Date;
} | null;

/** The image a card should draw (null = initials) and a version for cache-busting its URL. */
export function cardImage(githubImage: string | null, photo: StoredPhoto) {
  const version = photo ? photo.updatedAt.getTime().toString(36) : "gh";
  if (photo?.initials) return { image: null, version };
  if (photo?.data)
    return {
      image: `data:image/jpeg;base64,${Buffer.from(photo.data).toString("base64")}`,
      version,
    };
  return { image: githubImage, version };
}

/** The saved photo (512×512 JPEG) must be under 150 KB; the browser compresses it to fit. */
export const MAX_PHOTO_BYTES = 150 * 1024;

/**
 * Saves an uploaded photo. The browser sends a 512×512 JPEG as a data URL; this checks that it is
 * one (JPEG signature, size), so nothing else ever reaches the card renderer.
 */
export async function saveCardPhoto(userId: string, dataUrl: string) {
  const match = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
  if (!match) return "Upload a photo (JPEG, PNG or WebP).";
  const bytes = Buffer.from(match[1]!, "base64");
  if (bytes.length > MAX_PHOTO_BYTES)
    return "That photo is over 150 KB even after compressing. Try another one.";
  if (
    bytes.length < 1024 ||
    bytes[0] !== 0xff ||
    bytes[1] !== 0xd8 ||
    bytes[2] !== 0xff
  ) {
    return "That file doesn't look like a photo.";
  }
  await prisma.cardPhoto.upsert({
    where: { userId },
    create: { userId, data: bytes, initials: false },
    update: { data: bytes, initials: false },
  });
  return null;
}

export async function chooseInitials(userId: string) {
  await prisma.cardPhoto.upsert({
    where: { userId },
    create: { userId, data: null, initials: true },
    update: { data: null, initials: true },
  });
}

/** Back to the GitHub avatar. */
export async function resetCardPhoto(userId: string) {
  await prisma.cardPhoto.deleteMany({ where: { userId } });
}
