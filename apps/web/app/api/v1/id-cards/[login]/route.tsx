/* eslint-disable @next/next/no-img-element -- rendered to PNG by ImageResponse (Satori), where next/image does not apply */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { Role } from "@repo/db";
import { ImageResponse } from "next/og";
import { getIdCard, type IdCard } from "@/lib/id-card";

// GET /api/v1/id-cards/{login}: the participant's Mergio ID card as a PNG. Public, like the
// leaderboard profile. Docs: docs/api/id-cards.md.
//   (default)     the card alone, 800×1240, transparent outside its rounded corners: what people
//                 download and post
//   ?variant=og   1200×630 link preview (LinkedIn, X, WhatsApp): the card on a winter-night background
//   ?download=1   makes browsers save the file

type RouteContext = { params: Promise<{ login: string }> };

const asset = (name: string) => readFile(join(process.cwd(), "assets/id-card", name));
const dataUrl = (bytes: Buffer) => `data:image/png;base64,${bytes.toString("base64")}`;

// Loaded once per server instance.
const assets = Promise.all([
  asset("Geist-Medium.ttf"),
  asset("Geist-Bold.ttf"),
  asset("Geist-Black.ttf"),
  asset("mascot.png"),
  asset("gdg-white.png"),
]).then(([medium, bold, black, mascot, gdg]) => ({
  fonts: [
    { name: "Geist", data: medium, weight: 500 as const, style: "normal" as const },
    { name: "Geist", data: bold, weight: 700 as const, style: "normal" as const },
    { name: "Geist", data: black, weight: 900 as const, style: "normal" as const },
  ],
  mascot: dataUrl(mascot),
  gdg: dataUrl(gdg),
}));

const CARD_W = 800;
const CARD_H = 1240;
const INK = "#14213D";
const ICE = "#8CCBFF";

const THEME: Record<Role, { band: string; chip: string; chipText: string; accent: string }> = {
  CONTRIBUTOR: { band: "linear-gradient(120deg, #1A47B0 0%, #2F6FE4 55%, #4C8DF6 100%)", chip: "#E8F1FE", chipText: "#1F51C0", accent: "#2556C4" },
  MAINTAINER: { band: "linear-gradient(120deg, #0D6B36 0%, #188F4C 55%, #2DB566 100%)", chip: "#E6F4EA", chipText: "#137333", accent: "#188038" },
  MENTOR: { band: "linear-gradient(120deg, #5A22B0 0%, #7B3FD6 55%, #9C66F2 100%)", chip: "#F3E8FD", chipText: "#7B2FC9", accent: "#7B2FC9" },
};

const ROLE_WORD: Record<Role, string> = { CONTRIBUTOR: "CONTRIBUTOR", MAINTAINER: "MAINTAINER", MENTOR: "MENTOR" };

const STATEMENT: Record<Role, [string, string]> = {
  CONTRIBUTOR: ["Shipping real code to", "real open-source projects"],
  MAINTAINER: ["Reviewing, guiding and merging", "contributions to my project"],
  MENTOR: ["Helping students land their", "first open-source pull requests"],
};

// Two mountain ridges and a snowy ground line along the bottom of the top strip.
const MOUNTAINS = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="130" viewBox="0 0 800 130">
    <path d="M0 130V72L80 30L150 66L240 8L330 74L420 26L500 78L600 14L690 64L760 36L800 52V130Z" fill="#2C5397"/>
    <path d="M240 8L262 24L250 22L240 30L228 21L218 24Z M600 14L622 30L608 28L600 36L590 27L578 30Z M80 30L98 44L86 42L80 48L72 42L62 45Z" fill="#E8F1FE" opacity="0.9"/>
    <path d="M0 130V98L110 64L210 104L330 60L440 102L570 58L690 104L800 76V130Z" fill="#3A6AB8"/>
    <path d="M0 130V116C140 96 260 122 400 110C540 98 660 120 800 104V130Z" fill="#FFFFFF"/>
  </svg>`,
)}`;

const SNOW: [number, number, number][] = [
  [60, 120, 3], [150, 60, 2], [700, 120, 3], [740, 210, 2], [520, 70, 2], [300, 40, 2], [620, 260, 2], [90, 250, 2], [420, 300, 2],
];

/** GitHub avatars accept a size; ask for one sharp enough for the card. */
function avatarUrl(image: string) {
  try {
    const url = new URL(image);
    if (url.hostname.endsWith("githubusercontent.com")) url.searchParams.set("s", "400");
    return url.toString();
  } catch {
    return null;
  }
}

// Bar widths for the decorative barcode, derived from the ID and login.
function bars(seed: string) {
  return Array.from({ length: 30 }, (_, i) => 2 + ((seed.charCodeAt(i % seed.length) * (i + 7)) % 5));
}

function Card({ card, mascot, gdg, k }: { card: IdCard; mascot: string; gdg: string; k: number }) {
  const px = (n: number) => Math.round(n * k * 100) / 100;
  const theme = THEME[card.primaryRole];
  const avatar = card.image ? avatarUrl(card.image) : null;
  const initials = card.name.split(/\s+/).map((part) => part[0]).join("").slice(0, 2).toUpperCase();
  const nameSize = card.name.length > 24 ? 44 : card.name.length > 16 ? 52 : 60;

  const tile = (label: string, value: string, wide = false) => (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        ...(wide ? { width: "100%" } : { flex: 1 }),
        padding: `${px(18)}px ${px(24)}px`,
        borderRadius: px(22),
        backgroundColor: "#F4F8FE",
        border: `${px(2)}px solid #DCE7F6`,
      }}
    >
      <div style={{ fontSize: px(15), fontWeight: 700, letterSpacing: px(3), color: "#7A8AA6" }}>{label}</div>
      <div style={{ marginTop: px(6), fontSize: px(28), fontWeight: 900, color: INK, letterSpacing: px(-0.5) }}>{value}</div>
    </div>
  );

  return (
    <div
      style={{
        width: px(CARD_W),
        height: px(CARD_H),
        display: "flex",
        flexDirection: "column",
        borderRadius: px(48),
        overflow: "hidden",
        backgroundImage: "linear-gradient(180deg, #FFFFFF 40%, #F1F6FE 100%)",
        fontFamily: "Geist",
        position: "relative",
      }}
    >
      {/* ── Top strip ─────────────────────────────────────────── */}
      <div
        style={{
          height: px(410),
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          position: "relative",
          backgroundColor: "#0B1530",
          backgroundImage:
            "radial-gradient(circle at 80% 10%, rgba(140,203,255,0.45), transparent 45%), radial-gradient(circle at 10% 70%, rgba(150,120,255,0.35), transparent 42%), linear-gradient(160deg, #0B1530 0%, #132B5E 55%, #1F4FA8 100%)",
        }}
      >
        {SNOW.map(([x, y, r], i) => (
          <div key={i} style={{ position: "absolute", left: px(x), top: px(y), width: px(r * 2), height: px(r * 2), borderRadius: 999, backgroundColor: "rgba(255,255,255,0.8)" }} />
        ))}
        {/* holographic sheen */}
        <div style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", backgroundImage: "linear-gradient(115deg, transparent 30%, rgba(255,255,255,0.10) 44%, transparent 58%)" }} />
        {/* lanyard slot */}
        <div style={{ marginTop: px(24), width: px(140), height: px(26), borderRadius: 999, backgroundColor: "rgba(255,255,255,0.16)", display: "flex", alignItems: "center", justifyContent: "center" }}>
          <div style={{ width: px(112), height: px(10), borderRadius: 999, backgroundColor: "#060C1C" }} />
        </div>
        {/* organizer + edition */}
        <div style={{ display: "flex", alignItems: "center", width: "100%", padding: `${px(22)}px ${px(40)}px 0` }}>
          <img src={gdg} width={px(230)} height={px(41)} alt="" />
          <div
            style={{
              marginLeft: "auto",
              padding: `${px(8)}px ${px(16)}px`,
              borderRadius: 999,
              border: `${px(2)}px solid rgba(140,203,255,0.55)`,
              color: ICE,
              fontSize: px(15),
              fontWeight: 700,
              letterSpacing: px(3),
            }}
          >
            WINTER &apos;26
          </div>
        </div>
        {/* wordmark */}
        <div style={{ display: "flex", alignItems: "center", marginTop: px(26) }}>
          <img src={mascot} width={px(92)} height={px(108)} alt="" />
          <div style={{ marginLeft: px(14), fontSize: px(100), fontWeight: 900, color: "#FFFFFF", letterSpacing: px(-4), lineHeight: 1 }}>MERGIO</div>
        </div>
        <div style={{ marginTop: px(10), fontSize: px(17), fontWeight: 700, letterSpacing: px(5), color: ICE }}>OPEN SOURCE PROGRAM · 2027</div>
        <img src={MOUNTAINS} width={px(800)} height={px(130)} style={{ position: "absolute", left: 0, bottom: 0 }} alt="" />
      </div>

      {/* ── Photo ─────────────────────────────────────────────── */}
      <div style={{ display: "flex", justifyContent: "center", marginTop: px(-120) }}>
        <div
          style={{
            width: px(250),
            height: px(250),
            borderRadius: 999,
            padding: px(8),
            backgroundImage: `linear-gradient(135deg, #FFFFFF, ${ICE})`,
            boxShadow: `0 ${px(18)}px ${px(40)}px rgba(11,21,48,0.35)`,
            display: "flex",
          }}
        >
          <div style={{ width: "100%", height: "100%", borderRadius: 999, overflow: "hidden", display: "flex", alignItems: "center", justifyContent: "center", backgroundColor: "#E8F1FE", border: `${px(6)}px solid #FFFFFF` }}>
            {avatar ? (
              <img src={avatar} width={px(222)} height={px(222)} style={{ borderRadius: 999 }} alt="" />
            ) : (
              <div style={{ fontSize: px(84), fontWeight: 900, color: theme.accent }}>{initials}</div>
            )}
          </div>
        </div>
      </div>

      {/* ── Who ───────────────────────────────────────────────── */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", padding: `0 ${px(48)}px`, flex: 1 }}>
        <div style={{ marginTop: px(26), fontSize: px(nameSize), fontWeight: 900, color: INK, textAlign: "center", lineHeight: 1.08, letterSpacing: px(-1.5) }}>
          {card.name}
        </div>
        <div style={{ marginTop: px(10), fontSize: px(28), fontWeight: 500, color: "#5A6780" }}>{`@${card.login}`}</div>
        <div style={{ display: "flex", gap: px(10), marginTop: px(20) }}>
          {card.roles.map((role) => (
            <div key={role} style={{ padding: `${px(8)}px ${px(20)}px`, borderRadius: 999, backgroundColor: theme.chip, color: theme.chipText, fontSize: px(22), fontWeight: 700 }}>
              {role}
            </div>
          ))}
        </div>

        {/* what they do this season */}
        <div style={{ display: "flex", alignItems: "center", gap: px(18), marginTop: px(34), width: "100%" }}>
          <div style={{ flex: 1, height: px(2), backgroundImage: `linear-gradient(90deg, transparent, ${theme.accent})`, opacity: 0.5 }} />
          <div style={{ display: "flex", flexDirection: "column", alignItems: "center" }}>
            <div style={{ fontSize: px(24), fontWeight: 700, color: "#3B4A66" }}>{STATEMENT[card.primaryRole][0]}</div>
            <div style={{ fontSize: px(24), fontWeight: 700, color: theme.accent }}>{STATEMENT[card.primaryRole][1]}</div>
          </div>
          <div style={{ flex: 1, height: px(2), backgroundImage: `linear-gradient(90deg, ${theme.accent}, transparent)`, opacity: 0.5 }} />
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: px(14), width: "100%", marginTop: "auto", marginBottom: px(34) }}>
          <div style={{ display: "flex", gap: px(14), width: "100%" }}>
            {tile("PARTICIPANT ID", `#${card.number}`)}
            {tile("SEASON", "1 Feb – 1 Mar 2027")}
          </div>
          {card.college && tile("COLLEGE", card.college, true)}
        </div>
      </div>

      {/* ── Role band ─────────────────────────────────────────── */}
      <div
        style={{
          height: px(150),
          display: "flex",
          alignItems: "center",
          padding: `0 ${px(44)}px`,
          backgroundImage: theme.band,
          position: "relative",
        }}
      >
        <div style={{ position: "absolute", left: 0, top: 0, width: "100%", height: "100%", backgroundImage: "linear-gradient(115deg, transparent 35%, rgba(255,255,255,0.14) 50%, transparent 65%)" }} />
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ fontSize: px(46), fontWeight: 900, color: "#FFFFFF", letterSpacing: px(5), lineHeight: 1 }}>{ROLE_WORD[card.primaryRole]}</div>
          <div style={{ marginTop: px(12), fontSize: px(19), fontWeight: 700, color: "rgba(255,255,255,0.85)", letterSpacing: px(0.5) }}>
            {`mergio.in/id/${card.login}`}
          </div>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: px(4), marginLeft: "auto", height: px(70), padding: `0 ${px(14)}px`, backgroundColor: "#FFFFFF", borderRadius: px(10) }}>
          {bars(card.number + card.login).map((w, i) => (
            <div key={i} style={{ width: px(w), height: px(52), backgroundColor: INK }} />
          ))}
        </div>
      </div>
    </div>
  );
}

export async function GET(request: Request, { params }: RouteContext) {
  const { login } = await params;
  const card = await getIdCard(login);
  if (!card) return new Response("No Mergio ID card for this login.", { status: 404 });

  const { fonts, mascot, gdg } = await assets;
  const query = new URL(request.url).searchParams;
  const headers: Record<string, string> = {
    "Cache-Control": "public, max-age=300, s-maxage=3600, stale-while-revalidate=86400",
  };
  if (query.get("download") === "1") {
    headers["Content-Disposition"] = `attachment; filename="mergio-id-${card.login}.png"`;
  }

  if (query.get("variant") === "og") {
    const k = 560 / CARD_H;
    return new ImageResponse(
      (
        <div
          style={{
            width: "100%",
            height: "100%",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "#0B1530",
            backgroundImage:
              "radial-gradient(circle at 25% 20%, rgba(140,203,255,0.30), transparent 45%), radial-gradient(circle at 80% 85%, rgba(150,120,255,0.28), transparent 42%), linear-gradient(135deg, #0B1530 0%, #12254D 60%, #1B3A73 100%)",
          }}
        >
          <div style={{ display: "flex", boxShadow: "0 30px 70px rgba(0,0,0,0.55)", borderRadius: Math.round(48 * k) }}>
            <Card card={card} mascot={mascot} gdg={gdg} k={k} />
          </div>
        </div>
      ),
      { width: 1200, height: 630, fonts, headers },
    );
  }

  return new ImageResponse(<Card card={card} mascot={mascot} gdg={gdg} k={1} />, {
    width: CARD_W,
    height: CARD_H,
    fonts,
    headers,
  });
}
