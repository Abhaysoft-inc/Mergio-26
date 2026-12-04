// Artwork for the hanging ID badges (components/landing/id-badge.tsx): one open-source themed
// winter logo per badge. All original drawings on a 140 x 132 grid; decorative only.

import type { ReactNode } from "react";

const SNOW = "#FFFFFF";
const SNOW_EDGE = "#D5DEEA";
const INK = "#1D2433";
const RED = "#D23C46";
const RED_DARK = "#B52F39";
const CREAM = "#F4E7D4";
const BLUE = "#2F6FD6";
const ICE = "#8CCBFF";
const GOLD = "#FFC83D";
const GOLD_DARK = "#E0A21A";

function Art({ children }: { children: ReactNode }) {
  return (
    <svg viewBox="0 0 140 132" width="92" height="87" aria-hidden="true" focusable="false">
      <ellipse cx="70" cy="127" rx="44" ry="4" fill="rgba(14, 23, 38, .1)" />
      {children}
    </svg>
  );
}

/** A lump of snow sitting on a top edge from x1 to x2 at height y. */
function SnowCap({ x1, x2, y }: { x1: number; x2: number; y: number }) {
  const w = x2 - x1;
  const d = `M${x1} ${y + 2} q${w * 0.06} -9 ${w * 0.18} -7 q${w * 0.1} -7 ${w * 0.22} -3 q${w * 0.12} -8 ${w * 0.24} -1 q${w * 0.12} -6 ${w * 0.22} 0 q${w * 0.1} 0 ${w * 0.14} 9 Z`;
  return <path d={d} fill={SNOW} stroke={SNOW_EDGE} strokeWidth="1.5" strokeLinejoin="round" />;
}

function Face({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <ellipse cx="-8" cy="0" rx="2.8" ry="3.4" fill={INK} />
      <ellipse cx="8" cy="0" rx="2.8" ry="3.4" fill={INK} />
      <circle cx="-7" cy="-1.3" r="1" fill="#FFFFFF" />
      <circle cx="9" cy="-1.3" r="1" fill="#FFFFFF" />
      <ellipse cx="-14" cy="7" rx="4.5" ry="2.6" fill="#F29C9C" opacity=".6" />
      <ellipse cx="14" cy="7" rx="4.5" ry="2.6" fill="#F29C9C" opacity=".6" />
      <path d="M-5 7 Q0 12 5 7" fill="none" stroke={INK} strokeWidth="2.2" strokeLinecap="round" />
    </g>
  );
}

/** Hero: a coder bundled up in a knitted monkey cap, mittened thumb up. `uid` keeps the clip-path
 * id unique when the badge is on the page twice (wide screens and phones). */
export function CoderArt({ uid = "a" }: { uid?: string }) {
  const capId = `mascot-cap-${uid}`;
  return (
    <Art>
      <defs>
        <clipPath id={capId}>
          <path d="M28 104 C 18 72 26 30 70 24 C 114 30 122 72 112 104 C 100 113 40 113 28 104 Z" />
        </clipPath>
      </defs>

      {/* sweater */}
      <path fill="#2F6FD6" d="M18 132 C 20 106 44 96 70 96 C 96 96 120 106 122 132 Z" />
      <path
        fill="none"
        stroke="#BFE1FF"
        strokeWidth="2.4"
        strokeLinejoin="round"
        d="M32 116 l6 -5 l6 5 l6 -5 l6 5 l6 -5 l6 5 l6 -5 l6 5 l6 -5 l6 5 l6 -5 l6 5"
      />
      <text x="70" y="129" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" fill="#FFFFFF">
        {"</>"}
      </text>

      {/* the monkey cap: one knitted piece over head, ears and neck */}
      <path fill="#D23C46" d="M28 104 C 18 72 26 30 70 24 C 114 30 122 72 112 104 C 100 113 40 113 28 104 Z" />
      <g clipPath={`url(#${capId})`} stroke="#B52F39" strokeWidth="1.6" opacity=".7">
        {Array.from({ length: 15 }, (_, i) => (
          <path key={i} d={`M${22 + i * 7} 18 v96`} />
        ))}
      </g>
      {/* folded band across the forehead */}
      <path fill="#F4E7D4" d="M30 50 C 46 40 94 40 110 50 L 112 62 C 94 53 46 53 28 62 Z" />
      <g stroke="#E2D0B6" strokeWidth="1.4">
        {Array.from({ length: 12 }, (_, i) => (
          <path key={i} d={`M${36 + i * 6.2} ${47 - Math.sin((i / 11) * Math.PI) * 4} v11`} />
        ))}
      </g>
      {/* pom-pom */}
      <g fill="#F4E7D4">
        <circle cx="70" cy="20" r="11" />
        <circle cx="61" cy="15" r="5" />
        <circle cx="79" cy="15" r="5" />
        <circle cx="70" cy="10" r="5" />
      </g>

      {/* face, framed by the ribbed opening */}
      <ellipse cx="70" cy="78" rx="27" ry="23" fill="#F7D7B9" stroke="#A72A33" strokeWidth="4" />
      <g fill="#1D2433">
        <ellipse cx="60" cy="76" rx="3.4" ry="4.2" />
        <ellipse cx="80" cy="76" rx="3.4" ry="4.2" />
      </g>
      <g fill="#FFFFFF">
        <circle cx="61.2" cy="74.4" r="1.2" />
        <circle cx="81.2" cy="74.4" r="1.2" />
      </g>
      <g fill="#F29C9C" opacity=".65">
        <ellipse cx="53" cy="86" rx="5.5" ry="3.2" />
        <ellipse cx="87" cy="86" rx="5.5" ry="3.2" />
      </g>
      <ellipse cx="70" cy="83" rx="2.2" ry="1.5" fill="#E2A988" />
      <path d="M63 88 Q70 95 77 88" fill="none" stroke="#1D2433" strokeWidth="2.4" strokeLinecap="round" />

      {/* mitten, thumb up */}
      <g transform="rotate(-8 112 106)">
        <rect x="100" y="96" width="22" height="24" rx="10" fill="#D23C46" />
        <rect x="113" y="80" width="9" height="20" rx="4.5" fill="#D23C46" />
        <rect x="99" y="114" width="24" height="9" rx="3" fill="#F4E7D4" />
        <path d="M104 102 h12 M104 108 h12" stroke="#B52F39" strokeWidth="1.4" strokeLinecap="round" />
      </g>
    </Art>
  );
}

/** About: a laptop wrapped in a scarf, code and a heart on its screen. */
export function LaptopArt() {
  return (
    <Art>
      <rect x="30" y="36" width="80" height="70" rx="8" fill={INK} />
      <rect x="36" y="42" width="68" height="56" rx="4" fill="#0E1726" />
      <text x="70" y="70" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="19" fontWeight="700" fill={ICE}>
        {"</>"}
      </text>
      <path d="M70 92 l-7 -7 a4 4 0 0 1 7 -5 a4 4 0 0 1 7 5 z" fill={RED} />
      <SnowCap x1={30} x2={110} y={38} />
      <rect x="14" y="104" width="112" height="7" rx="3.5" fill="#DCE4EE" />
      <path d="M20 111 h100 l-8 9 H28 Z" fill="#C3CEDD" />
      {/* scarf over the corner of the screen */}
      <path d="M96 38 q18 2 16 26 l-6 34 l-11 -2 l6 -32 q2 -14 -10 -18 z" fill={RED} />
      <path d="M97 84 l11 2 M99 74 l11 2 M101 64 l10 1" stroke={CREAM} strokeWidth="2.4" strokeLinecap="round" />
      <path d="M95 98 l-2 7 M100 99 l-1 7 M105 100 l0 7" stroke={RED_DARK} strokeWidth="2" strokeLinecap="round" />
    </Art>
  );
}

/** How it works: a branch forking off and merging back, nodes capped with snow. */
export function MergeArt() {
  return (
    <Art>
      <path d="M52 30 V112" stroke={BLUE} strokeWidth="7" strokeLinecap="round" fill="none" />
      <path d="M52 44 C 52 62 92 54 92 72 C 92 90 52 84 52 102" stroke={ICE} strokeWidth="7" strokeLinecap="round" fill="none" />
      <circle cx="52" cy="28" r="11" fill="#FFFFFF" stroke={BLUE} strokeWidth="5" />
      <circle cx="92" cy="72" r="11" fill="#FFFFFF" stroke={ICE} strokeWidth="5" />
      <circle cx="52" cy="110" r="11" fill={BLUE} stroke={BLUE} strokeWidth="5" />
      <path d="M47 110 l4 4 l7 -8" fill="none" stroke="#FFFFFF" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      <SnowCap x1={39} x2={65} y={18} />
      <SnowCap x1={79} x2={105} y={62} />
      <text x="104" y="40" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" fill={BLUE}>
        fork
      </text>
      <text x="66" y="124" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" fill={BLUE}>
        merge
      </text>
    </Art>
  );
}

/** Scoring: a happy star in earmuffs, with a points tag. */
export function StarArt() {
  const points = Array.from({ length: 10 }, (_, i) => {
    const r = i % 2 === 0 ? 46 : 21;
    const a = (Math.PI / 5) * i - Math.PI / 2;
    return `${(70 + r * Math.cos(a)).toFixed(1)},${(74 + r * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
  return (
    <Art>
      <polygon points={points} fill={GOLD} stroke={GOLD_DARK} strokeWidth="3" strokeLinejoin="round" />
      <path d="M34 60 Q70 6 106 60" fill="none" stroke={RED} strokeWidth="5" strokeLinecap="round" />
      <circle cx="34" cy="62" r="10" fill={CREAM} stroke="#E2D0B6" strokeWidth="2" />
      <circle cx="106" cy="62" r="10" fill={CREAM} stroke="#E2D0B6" strokeWidth="2" />
      <Face x={70} y={76} />
      <rect x="94" y="100" width="40" height="19" rx="9.5" fill="#1A8F57" />
      <text x="114" y="113.5" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" fill="#FFFFFF">
        +10
      </text>
    </Art>
  );
}

/** Timeline: a snowy desk calendar counting a month. */
export function CalendarArt() {
  return (
    <Art>
      <rect x="28" y="32" width="84" height="86" rx="10" fill="#FFFFFF" stroke="#D5DEEA" strokeWidth="2" />
      <path d="M28 42 a10 10 0 0 1 10 -10 h64 a10 10 0 0 1 10 10 v14 h-84 z" fill={RED} />
      <SnowCap x1={28} x2={112} y={32} />
      <rect x="44" y="20" width="8" height="20" rx="4" fill={INK} />
      <rect x="88" y="20" width="8" height="20" rx="4" fill={INK} />
      <text x="70" y="98" textAnchor="middle" fontFamily="ui-sans-serif, system-ui, sans-serif" fontSize="40" fontWeight="700" fill="#0E1726">
        31
      </text>
      <text x="70" y="111" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="9" fontWeight="700" letterSpacing="2" fill="#5D6A7C">
        DAYS
      </text>
    </Art>
  );
}

/** Prizes: a wrapped gift with a gold bow and snow on the lid. */
export function GiftArt() {
  return (
    <Art>
      <rect x="30" y="66" width="80" height="52" rx="6" fill={BLUE} />
      <rect x="24" y="52" width="92" height="18" rx="5" fill="#3D86F0" />
      <rect x="62" y="52" width="16" height="66" fill={GOLD} />
      <SnowCap x1={24} x2={60} y={52} />
      <SnowCap x1={80} x2={116} y={52} />
      <ellipse cx="57" cy="44" rx="14" ry="8.5" transform="rotate(-24 57 44)" fill={GOLD} stroke={GOLD_DARK} strokeWidth="2.5" />
      <ellipse cx="83" cy="44" rx="14" ry="8.5" transform="rotate(24 83 44)" fill={GOLD} stroke={GOLD_DARK} strokeWidth="2.5" />
      <circle cx="70" cy="50" r="6.5" fill={GOLD} stroke={GOLD_DARK} strokeWidth="2.5" />
      <g fill={ICE}>
        <path d="M20 26 l2.5 6 l6 2.5 l-6 2.5 l-2.5 6 l-2.5 -6 l-6 -2.5 l6 -2.5 z" />
        <path d="M118 22 l2 4.5 l4.5 2 l-4.5 2 l-2 4.5 l-2 -4.5 l-4.5 -2 l4.5 -2 z" />
      </g>
    </Art>
  );
}

/** Maintainers: a repository (a book) in a beanie, with a star count. */
export function RepoArt() {
  return (
    <Art>
      <rect x="34" y="42" width="72" height="78" rx="8" fill={INK} />
      <rect x="96" y="46" width="8" height="70" rx="2" fill={CREAM} />
      <rect x="46" y="64" width="42" height="26" rx="5" fill="#2B3446" />
      <text x="67" y="81" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="11" fontWeight="700" fill={ICE}>
        repo
      </text>
      <path d="M57 98 l2.4 5 l5.4 .7 l-4 3.8 l1 5.4 l-4.8 -2.6 l-4.8 2.6 l1 -5.4 l-4 -3.8 l5.4 -.7 z" fill={GOLD} />
      <text x="70" y="111" fontFamily="ui-monospace, monospace" fontSize="10" fontWeight="700" fill={GOLD}>
        128
      </text>
      <path d="M78 120 v10 l5 -4 l5 4 v-10 z" fill={RED} />
      {/* beanie */}
      <path d="M32 46 Q70 2 108 46 Z" fill={BLUE} />
      <rect x="28" y="38" width="84" height="13" rx="6.5" fill="#BFE1FF" />
      <circle cx="70" cy="13" r="8" fill="#FFFFFF" stroke={SNOW_EDGE} strokeWidth="1.5" />
    </Art>
  );
}

/** FAQ: a speech bubble with a question mark, wrapped in a scarf. */
export function QuestionArt() {
  return (
    <Art>
      <path
        d="M44 26 h52 a22 22 0 0 1 22 22 v24 a22 22 0 0 1 -22 22 h-40 l-18 16 l4 -17 a22 22 0 0 1 -20 -21 v-24 a22 22 0 0 1 22 -22 z"
        fill="#FFFFFF"
        stroke="#C9D3E0"
        strokeWidth="2.5"
      />
      <text x="70" y="78" textAnchor="middle" fontFamily="ui-sans-serif, system-ui, sans-serif" fontSize="48" fontWeight="800" fill={BLUE}>
        ?
      </text>
      <SnowCap x1={34} x2={106} y={26} />
      <path d="M26 82 q44 16 92 -2 l1 11 q-48 18 -94 2 z" fill={RED} />
      <path d="M100 90 l8 26 l-10 2 l-6 -25 z" fill={RED} />
      <path d="M94 104 l10 -2 M96 111 l10 -2" stroke={CREAM} strokeWidth="2.4" strokeLinecap="round" />
    </Art>
  );
}
