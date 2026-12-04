import "server-only";
import { readFile } from "node:fs/promises";
import { join } from "node:path";

// Shared by the card images (/api/v1/id-cards, /api/v1/team-cards): fonts, logos and small
// drawing helpers. Files live in assets/id-card (traced into the routes by next.config.ts).

const asset = (name: string) =>
  readFile(join(process.cwd(), "assets/id-card", name));
const dataUrl = (bytes: Buffer) =>
  `data:image/png;base64,${bytes.toString("base64")}`;

/** Fonts (Geist 500/700/900) and logos as data URLs, loaded once per server instance. */
export const cardAssets = Promise.all([
  asset("Geist-Medium.ttf"),
  asset("Geist-Bold.ttf"),
  asset("Geist-Black.ttf"),
  asset("mascot.png"),
  asset("gdg-white.png"),
]).then(([medium, bold, black, mascot, gdg]) => ({
  fonts: [
    {
      name: "Geist",
      data: medium,
      weight: 500 as const,
      style: "normal" as const,
    },
    {
      name: "Geist",
      data: bold,
      weight: 700 as const,
      style: "normal" as const,
    },
    {
      name: "Geist",
      data: black,
      weight: 900 as const,
      style: "normal" as const,
    },
  ],
  mascot: dataUrl(mascot),
  gdg: dataUrl(gdg),
}));

/** GitHub avatars accept a size; ask for one sharp enough for the card. */
export function avatarUrl(image: string | null) {
  if (!image) return null;
  try {
    const url = new URL(image);
    if (url.hostname.endsWith("githubusercontent.com"))
      url.searchParams.set("s", "400");
    return url.toString();
  } catch {
    return null;
  }
}

export function initials(name: string) {
  return name
    .split(/\s+/)
    .map((part) => part[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

/** Bar widths for a decorative barcode, derived from a seed string. */
export function barcode(seed: string, count = 30) {
  return Array.from(
    { length: count },
    (_, i) => 2 + ((seed.charCodeAt(i % seed.length) * (i + 7)) % 5),
  );
}

/** Two mountain ridges with snow caps and a ground line, 800×130, as an SVG data URL. */
export function mountains(
  back: string,
  front: string,
  ground: string,
  caps = "#E8F1FE",
) {
  return `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="130" viewBox="0 0 800 130">
      <path d="M0 130V72L80 30L150 66L240 8L330 74L420 26L500 78L600 14L690 64L760 36L800 52V130Z" fill="${back}"/>
      <path d="M240 8L262 24L250 22L240 30L228 21L218 24Z M600 14L622 30L608 28L600 36L590 27L578 30Z M80 30L98 44L86 42L80 48L72 42L62 45Z" fill="${caps}" opacity="0.9"/>
      <path d="M0 130V98L110 64L210 104L330 60L440 102L570 58L690 104L800 76V130Z" fill="${front}"/>
      <path d="M0 130V116C140 96 260 122 400 110C540 98 660 120 800 104V130Z" fill="${ground}"/>
    </svg>`,
  )}`;
}

/** Cache headers for card images, plus a download header when asked. */
export function cardHeaders(request: Request, filename: string) {
  const headers: Record<string, string> = {
    "Cache-Control":
      "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
  };
  if (new URL(request.url).searchParams.get("download") === "1") {
    headers["Content-Disposition"] = `attachment; filename="${filename}"`;
  }
  return headers;
}
