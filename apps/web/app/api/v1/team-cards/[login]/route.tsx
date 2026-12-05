/* eslint-disable @next/next/no-img-element -- rendered to PNG by ImageResponse (Satori), where next/image does not apply */
import { ImageResponse } from "next/og";
import {
  avatarUrl,
  barcode,
  cardAssets,
  cardHeaders,
  initials,
  mountains,
} from "@/lib/card-assets";
import { getTeamCard, type TeamCard } from "@/lib/team-card";

// GET /api/v1/team-cards/{login}: an organizing-team member's ID card as a PNG (black and gold).
// Public: it is their proof of being on the team. Docs: docs/api/team-cards.md.
//   (default)     the card alone, 800×1240, transparent outside its rounded corners
//   ?variant=og   1200×630 link preview
//   ?download=1   makes browsers save the file

type RouteContext = { params: Promise<{ login: string }> };

const CARD_W = 800;
const CARD_H = 1240;
const GOLD = "#F2C94C";
const GOLD_FOIL =
  "linear-gradient(135deg, #8A6A1F 0%, #F7E08A 22%, #C9972B 45%, #FFF1B8 62%, #B8862B 82%, #F2D27A 100%)";
const NIGHT = "#0A0F1C";

const MOUNTAINS = mountains("#1C2540", "#26314F", NIGHT, "#F7E9C0");

const SNOW: [number, number, number][] = [
  [60, 120, 3],
  [150, 60, 2],
  [700, 120, 3],
  [740, 210, 2],
  [520, 70, 2],
  [300, 40, 2],
  [620, 260, 2],
  [90, 250, 2],
  [420, 300, 2],
];

const CHECK = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><path d="M12 25l8 8 16-18" fill="none" stroke="#0A0F1C" stroke-width="6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
)}`;

// Organizer edition: for designations that include "Organizer" (e.g. "Organizer & Tech Lead").
// Holographic foil, star seal and ribbon, sparkles, corner brackets.
const HOLO_FOIL =
  "linear-gradient(125deg, #C9972B 0%, #FFF1B8 14%, #9FE3FF 28%, #F5C6FF 42%, #FFE29A 56%, #FFFFFF 66%, #B8862B 80%, #F7E08A 100%)";
const isOrganizer = (title: string) => /\borgani[sz]er\b/i.test(title);

const STAR_PATH =
  "M24 3l6.2 13.4 14.6 1.6-10.9 9.9 3.1 14.4L24 35l-13 7.3 3.1-14.4L3.2 18l14.6-1.6z";
const STAR = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="48" viewBox="0 0 48 48"><path d="${STAR_PATH}" fill="#0A0F1C"/></svg>`,
)}`;
const STAR_DARK_SMALL = STAR;
const SPARKLE = `data:image/svg+xml;utf8,${encodeURIComponent(
  `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40" viewBox="0 0 40 40"><path d="M20 0C21.5 13 27 18.5 40 20 27 21.5 21.5 27 20 40 18.5 27 13 21.5 0 20 13 18.5 18.5 13 20 0Z" fill="#FFE9A8"/></svg>`,
)}`;
const SPARKLES: [number, number, number][] = [
  [48, 150, 26],
  [712, 200, 22],
  [640, 40, 16],
  [150, 300, 14],
  [690, 330, 12],
];

const monthYear = (date: Date) =>
  date.toLocaleString("en-IN", {
    month: "short",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

function Card({
  card,
  mascot,
  gdg,
  k,
}: {
  card: TeamCard;
  mascot: string;
  gdg: string;
  k: number;
}) {
  const px = (n: number) => Math.round(n * k * 100) / 100;
  const avatar = avatarUrl(card.image);
  const org = isOrganizer(card.title);
  const foil = org ? HOLO_FOIL : GOLD_FOIL;
  const nameSize = card.name.length > 24 ? 44 : card.name.length > 16 ? 52 : 60;

  const tile = (label: string, value: string) => (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        flex: 1,
        padding: `${px(18)}px ${px(24)}px`,
        borderRadius: px(22),
        backgroundColor: "#121A2E",
        border: `${px(2)}px solid rgba(242,201,76,0.28)`,
      }}
    >
      <div
        style={{
          fontSize: px(15),
          fontWeight: 700,
          letterSpacing: px(3),
          color: "#B89A4E",
        }}
      >
        {label}
      </div>
      <div
        style={{
          marginTop: px(6),
          fontSize: px(28),
          fontWeight: 900,
          color: "#FFFFFF",
          letterSpacing: px(-0.5),
        }}
      >
        {value}
      </div>
    </div>
  );

  return (
    // gold foil frame
    <div
      style={{
        width: px(CARD_W),
        height: px(CARD_H),
        display: "flex",
        borderRadius: px(48),
        padding: px(org ? 10 : 7),
        backgroundImage: foil,
      }}
    >
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          borderRadius: px(42),
          overflow: "hidden",
          fontFamily: "Geist",
          position: "relative",
          backgroundColor: NIGHT,
          backgroundImage:
            "radial-gradient(circle at 50% 70%, rgba(242,201,76,0.10), transparent 55%), linear-gradient(180deg, #0A0F1C 0%, #0D1426 100%)",
        }}
      >
        {/* ── Top strip ───────────────────────────────────────── */}
        <div
          style={{
            height: px(420),
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            position: "relative",
            backgroundColor: "#070B16",
            backgroundImage:
              "radial-gradient(circle at 82% 8%, rgba(242,201,76,0.42), transparent 42%), radial-gradient(circle at 8% 75%, rgba(150,120,255,0.30), transparent 40%), linear-gradient(165deg, #05080F 0%, #10193A 60%, #1A2A5C 100%)",
          }}
        >
          {SNOW.map(([x, y, r], i) => (
            <div
              key={i}
              style={{
                position: "absolute",
                left: px(x),
                top: px(y),
                width: px(r * 2),
                height: px(r * 2),
                borderRadius: 999,
                backgroundColor: "rgba(255,241,200,0.85)",
              }}
            />
          ))}
          {org &&
            SPARKLES.map(([x, y, size], i) => (
              <img
                key={`sp${i}`}
                src={SPARKLE}
                width={px(size)}
                height={px(size)}
                style={{ position: "absolute", left: px(x), top: px(y) }}
                alt=""
              />
            ))}
          <div
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: "100%",
              height: "100%",
              backgroundImage:
                "linear-gradient(115deg, transparent 28%, rgba(255,236,170,0.14) 42%, transparent 56%)",
            }}
          />
          {/* lanyard slot */}
          <div
            style={{
              marginTop: px(22),
              width: px(140),
              height: px(26),
              borderRadius: 999,
              backgroundImage: foil,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <div
              style={{
                width: px(112),
                height: px(10),
                borderRadius: 999,
                backgroundColor: "#04060C",
              }}
            />
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              width: "100%",
              padding: `${px(20)}px ${px(40)}px 0`,
            }}
          >
            <img src={gdg} width={px(230)} height={px(41)} alt="" />
            <div
              style={{
                marginLeft: "auto",
                padding: `${px(8)}px ${px(16)}px`,
                borderRadius: 999,
                border: `${px(2)}px solid rgba(242,201,76,0.7)`,
                color: GOLD,
                fontSize: px(15),
                fontWeight: 700,
                letterSpacing: px(3),
              }}
            >
              2027 EDITION
            </div>
          </div>
          <div
            style={{ display: "flex", alignItems: "center", marginTop: px(22) }}
          >
            <img src={mascot} width={px(88)} height={px(104)} alt="" />
            <div
              style={{
                marginLeft: px(14),
                fontSize: px(96),
                fontWeight: 900,
                color: "#FFFFFF",
                letterSpacing: px(-4),
                lineHeight: 1,
              }}
            >
              MERGIO
            </div>
          </div>
          {/* ribbon */}
          <div
            style={{
              marginTop: px(16),
              padding: `${px(10)}px ${px(30)}px`,
              borderRadius: 999,
              backgroundImage: foil,
              color: "#1A1305",
              fontSize: px(org ? 22 : 20),
              fontWeight: 900,
              letterSpacing: px(7),
              boxShadow: `0 ${px(8)}px ${px(24)}px rgba(242,201,76,${org ? 0.55 : 0.35})`,
              display: "flex",
              alignItems: "center",
              gap: px(12),
            }}
          >
            {org && (
              <img
                src={STAR_DARK_SMALL}
                width={px(20)}
                height={px(20)}
                alt=""
              />
            )}
            {org ? "ORGANIZER" : "ORGANIZING TEAM"}
            {org && (
              <img
                src={STAR_DARK_SMALL}
                width={px(20)}
                height={px(20)}
                alt=""
              />
            )}
          </div>
          <img
            src={MOUNTAINS}
            width={px(786)}
            height={px(128)}
            style={{ position: "absolute", left: 0, bottom: 0 }}
            alt=""
          />
        </div>

        {/* ── Photo with the verified seal ────────────────────── */}
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            marginTop: px(-112),
            position: "relative",
          }}
        >
          <div
            style={{
              width: px(250),
              height: px(250),
              borderRadius: 999,
              padding: px(8),
              backgroundImage: foil,
              boxShadow: `0 0 ${px(50)}px rgba(242,201,76,0.35)`,
              display: "flex",
            }}
          >
            <div
              style={{
                width: "100%",
                height: "100%",
                borderRadius: 999,
                overflow: "hidden",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                backgroundColor: "#1A2338",
                border: `${px(6)}px solid ${NIGHT}`,
              }}
            >
              {avatar ? (
                <img
                  src={avatar}
                  width={px(222)}
                  height={px(222)}
                  style={{ borderRadius: 999 }}
                  alt=""
                />
              ) : (
                <div style={{ fontSize: px(84), fontWeight: 900, color: GOLD }}>
                  {initials(card.name)}
                </div>
              )}
            </div>
          </div>
          <div
            style={{
              position: "absolute",
              left: px(486),
              top: px(170),
              width: px(78),
              height: px(78),
              borderRadius: 999,
              backgroundImage: foil,
              border: `${px(5)}px solid ${NIGHT}`,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <img
              src={org ? STAR : CHECK}
              width={px(org ? 44 : 40)}
              height={px(org ? 44 : 40)}
              alt=""
            />
          </div>
        </div>

        {/* ── Who ─────────────────────────────────────────────── */}
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            padding: `0 ${px(48)}px`,
            flex: 1,
          }}
        >
          <div
            style={{
              marginTop: px(24),
              fontSize: px(nameSize),
              fontWeight: 900,
              color: "#FFFFFF",
              textAlign: "center",
              lineHeight: 1.08,
              letterSpacing: px(-1.5),
              textShadow: org
                ? `0 0 ${px(28)}px rgba(242,201,76,0.55)`
                : "none",
            }}
          >
            {card.name}
          </div>
          <div
            style={{
              marginTop: px(8),
              fontSize: px(26),
              fontWeight: 500,
              color: "#93A0BA",
            }}
          >{`@${card.login}`}</div>
          <div
            style={{
              marginTop: px(18),
              fontSize: px(org ? 38 : 34),
              fontWeight: 900,
              color: org ? "#FFD966" : GOLD,
              letterSpacing: px(0.5),
              textAlign: "center",
            }}
          >
            {card.title}
          </div>
          {card.team && (
            <div
              style={{
                marginTop: px(12),
                padding: `${px(7)}px ${px(20)}px`,
                borderRadius: 999,
                border: `${px(2)}px solid rgba(242,201,76,0.6)`,
                color: "#F7E08A",
                fontSize: px(20),
                fontWeight: 700,
              }}
            >
              {`${card.team} team`}
            </div>
          )}

          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: px(18),
              marginTop: px(28),
              width: "100%",
            }}
          >
            <div
              style={{
                flex: 1,
                height: px(2),
                backgroundImage: "linear-gradient(90deg, transparent, #C9972B)",
              }}
            />
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
              }}
            >
              <div
                style={{ fontSize: px(22), fontWeight: 700, color: "#C5CEDE" }}
              >
                {org ? "Leading Mergio 2027 for" : "Building Mergio 2027 for"}
              </div>
              <div
                style={{ fontSize: px(22), fontWeight: 700, color: "#F7E08A" }}
              >
                students across India
              </div>
            </div>
            <div
              style={{
                flex: 1,
                height: px(2),
                backgroundImage: "linear-gradient(90deg, #C9972B, transparent)",
              }}
            />
          </div>

          <div
            style={{
              display: "flex",
              gap: px(14),
              width: "100%",
              marginTop: "auto",
              marginBottom: px(32),
            }}
          >
            {tile(org ? "ORGANIZER ID" : "TEAM ID", `#${card.number}`)}
            {tile("MEMBER SINCE", monthYear(card.since))}
          </div>
        </div>

        {/* ── Gold band ───────────────────────────────────────── */}
        <div
          style={{
            height: px(150),
            display: "flex",
            alignItems: "center",
            padding: `0 ${px(40)}px`,
            backgroundImage: foil,
            position: "relative",
          }}
        >
          <div
            style={{
              position: "absolute",
              left: 0,
              top: 0,
              width: "100%",
              height: "100%",
              backgroundImage:
                "linear-gradient(115deg, transparent 35%, rgba(255,255,255,0.35) 50%, transparent 65%)",
            }}
          />
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                fontSize: px(38),
                fontWeight: 900,
                color: "#1A1305",
                letterSpacing: px(4),
                lineHeight: 1,
              }}
            >
              {org && (
                <img
                  src={STAR}
                  width={px(34)}
                  height={px(34)}
                  style={{ marginRight: px(12) }}
                  alt=""
                />
              )}
              ORGANIZER
            </div>
            <div
              style={{
                marginTop: px(12),
                fontSize: px(18),
                fontWeight: 700,
                color: "rgba(26,19,5,0.8)",
              }}
            >{`Verify: mergio.in/team/${card.login}`}</div>
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: px(4),
              marginLeft: "auto",
              height: px(70),
              padding: `0 ${px(14)}px`,
              backgroundColor: "#FFF8E1",
              borderRadius: px(10),
            }}
          >
            {barcode(card.number + card.login).map((w, i) => (
              <div
                key={i}
                style={{
                  width: px(w),
                  height: px(52),
                  backgroundColor: "#1A1305",
                }}
              />
            ))}
          </div>
        </div>
        {org &&
          (["left", "right"] as const).map((side) => (
            // gold corner brackets at the top of the card
            <div
              key={side}
              style={{
                position: "absolute",
                top: px(18),
                [side]: px(18),
                width: px(46),
                height: px(46),
                borderTop: `${px(4)}px solid #FFE29A`,
                ...(side === "left"
                  ? { borderLeft: `${px(4)}px solid #FFE29A` }
                  : { borderRight: `${px(4)}px solid #FFE29A` }),
              }}
            />
          ))}
      </div>
    </div>
  );
}

export async function GET(request: Request, { params }: RouteContext) {
  const { login } = await params;
  const card = await getTeamCard(login);
  if (!card)
    return new Response("No Mergio team card for this login.", { status: 404 });

  const { fonts, mascot, gdg } = await cardAssets;
  const headers = cardHeaders(request, `mergio-team-${card.login}.png`);

  if (new URL(request.url).searchParams.get("variant") === "og") {
    const k = 560 / CARD_H;
    return new ImageResponse(
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          backgroundColor: "#05080F",
          backgroundImage:
            "radial-gradient(circle at 22% 18%, rgba(242,201,76,0.28), transparent 42%), radial-gradient(circle at 82% 86%, rgba(150,120,255,0.22), transparent 40%), linear-gradient(135deg, #05080F 0%, #0E1630 60%, #18264F 100%)",
        }}
      >
        <div
          style={{
            display: "flex",
            boxShadow:
              "0 30px 80px rgba(0,0,0,0.6), 0 0 60px rgba(242,201,76,0.25)",
            borderRadius: Math.round(48 * k),
          }}
        >
          <Card card={card} mascot={mascot} gdg={gdg} k={k} />
        </div>
      </div>,
      { width: 1200, height: 630, fonts, headers },
    );
  }

  return new ImageResponse(
    <Card card={card} mascot={mascot} gdg={gdg} k={1} />,
    { width: CARD_W, height: CARD_H, fonts, headers },
  );
}
