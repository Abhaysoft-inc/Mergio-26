// A winter city at night along the bottom of the signed-in app (dark theme): a distant skyline
// with lit windows, snow-roofed townhouses, an iron railing, and a snowy promenade lined with
// glowing street lamps, a bench, a bare snowy tree and a decorated pine. Original artwork, drawn
// in code; a seeded random keeps the windows identical on the server and in the browser.

const W = 1440;
const H = 320;
const GROUND = 254;

function seeded(seed: number) {
  let t = seed;
  return () => {
    t = (t + 0x6d2b79f5) | 0;
    let r = Math.imul(t ^ (t >>> 15), 1 | t);
    r = (r + Math.imul(r ^ (r >>> 7), 61 | r)) ^ r;
    return ((r ^ (r >>> 14)) >>> 0) / 4294967296;
  };
}

type Building = { x: number; w: number; h: number; windows: { x: number; y: number; o: number }[]; spire: boolean };

function skyline(seed: number, from: number, to: number, minH: number, maxH: number, base: number, win: number) {
  const rand = seeded(seed);
  const buildings: Building[] = [];
  for (let x = from; x < to; ) {
    const w = 34 + Math.round(rand() * 54);
    const h = minH + Math.round(rand() * (maxH - minH));
    const windows: Building["windows"] = [];
    for (let wy = base - h + 10; wy < base - 8; wy += win + 5) {
      for (let wx = x + 6; wx < x + w - 6; wx += win + 4) {
        if (rand() < 0.38) windows.push({ x: wx, y: wy, o: 0.45 + rand() * 0.5 });
      }
    }
    buildings.push({ x, w, h, windows, spire: rand() < 0.18 });
    x += w + Math.round(rand() * 6);
  }
  return buildings;
}

const FAR = skyline(7, -20, W + 20, 70, 175, 236, 3);
const NEAR_LEFT = skyline(21, -10, 250, 110, 165, 244, 6);
const NEAR_RIGHT = skyline(42, 1190, W + 10, 105, 160, 244, 6);
const LAMPS = [180, 470, 760, 1050];

function Buildings({ list, base, fill, roof, warm }: { list: Building[]; base: number; fill: string; roof?: boolean; warm: string }) {
  return (
    <g>
      {list.map((b) => (
        <g key={b.x}>
          <rect x={b.x} y={base - b.h} width={b.w} height={b.h} fill={fill} />
          {b.spire && <path d={`M${b.x + b.w / 2 - 3} ${base - b.h} L${b.x + b.w / 2} ${base - b.h - 26} L${b.x + b.w / 2 + 3} ${base - b.h} Z`} fill={fill} />}
          {roof && (
            <path
              d={`M${b.x - 2} ${base - b.h + 3} q${b.w * 0.25} -7 ${b.w * 0.5} -4 q${b.w * 0.25} -5 ${b.w * 0.5 + 4} 2 v4 h-${b.w + 4} z`}
              fill="#DCE6F6"
            />
          )}
          {b.windows.map((w) => (
            <rect key={`${w.x}-${w.y}`} x={w.x} y={w.y} width={roof ? 6 : 3} height={roof ? 8 : 4} fill={warm} opacity={w.o} />
          ))}
        </g>
      ))}
    </g>
  );
}

function Lamp({ x }: { x: number }) {
  const top = GROUND - 118;
  return (
    <g>
      {/* glow in the snowy air and the pool of light on the ground */}
      <circle cx={x} cy={top + 8} r="70" fill="url(#lamp-halo)" />
      <ellipse cx={x} cy={GROUND + 6} rx="92" ry="13" fill="url(#lamp-pool)" />
      {/* post */}
      <rect x={x - 2.5} y={top + 16} width="5" height={GROUND - top - 16} fill="#060A16" />
      <rect x={x - 6} y={GROUND - 8} width="12" height="8" rx="2" fill="#060A16" />
      <path d={`M${x - 4} ${top + 30} h8 l2 6 h-12 z`} fill="#060A16" />
      {/* lantern */}
      <path d={`M${x - 9} ${top + 2} h18 l-3 16 h-12 z`} fill="#FFE3AA" />
      <path d={`M${x - 11} ${top + 2} h22 l-5 -7 h-12 z`} fill="#060A16" />
      <path d={`M${x - 10} ${top - 4} q10 -7 20 0 z`} fill="#E4ECF8" />
      <rect x={x - 6} y={top + 18} width="12" height="3" fill="#060A16" />
    </g>
  );
}

export function CityScene() {
  return (
    <svg className="city-scene" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMax slice" aria-hidden="true" focusable="false">
      <defs>
        <radialGradient id="lamp-halo">
          <stop offset="0" stopColor="#FFD796" stopOpacity=".75" />
          <stop offset=".25" stopColor="#FFB867" stopOpacity=".32" />
          <stop offset="1" stopColor="#FFB867" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="lamp-pool">
          <stop offset="0" stopColor="#FFD9A0" stopOpacity=".85" />
          <stop offset="1" stopColor="#FFD9A0" stopOpacity="0" />
        </radialGradient>
        <linearGradient id="city-snow" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#AFBEDD" />
          <stop offset=".5" stopColor="#6E82AE" />
          <stop offset="1" stopColor="#36466F" />
        </linearGradient>
        <linearGradient id="city-haze" x1="0" x2="0" y1="0" y2="1">
          <stop offset="0" stopColor="#1B2C5C" stopOpacity="0" />
          <stop offset="1" stopColor="#1B2C5C" stopOpacity=".55" />
        </linearGradient>
      </defs>

      {/* distant skyline, softened by the snowy haze */}
      <Buildings list={FAR} base={236} fill="#13214A" warm="#FFCF8A" />
      <rect x="0" y="80" width={W} height="160" fill="url(#city-haze)" />
      {/* townhouses at both ends, snow on the roofs */}
      <Buildings list={NEAR_LEFT} base={244} fill="#0B1534" roof warm="#FFC879" />
      <Buildings list={NEAR_RIGHT} base={244} fill="#0B1534" roof warm="#FFC879" />

      {/* iron railing along the promenade */}
      <g fill="#070C1C">
        <rect x="0" y="226" width={W} height="2.5" />
        <rect x="0" y="246" width={W} height="2" />
        {Array.from({ length: Math.ceil(W / 9) }, (_, i) => (
          <rect key={i} x={i * 9} y="226" width="1.6" height="26" />
        ))}
      </g>

      {/* snowy ground */}
      <path d={`M0 ${GROUND} Q ${W * 0.3} ${GROUND - 8} ${W / 2} ${GROUND - 4} T ${W} ${GROUND} V ${H} H 0 Z`} fill="url(#city-snow)" />
      <path d={`M0 ${GROUND + 1} Q ${W * 0.3} ${GROUND - 7} ${W / 2} ${GROUND - 3} T ${W} ${GROUND + 1}`} fill="none" stroke="#EEF3FB" strokeWidth="2" opacity=".7" />

      {LAMPS.map((x) => (
        <Lamp key={x} x={x} />
      ))}

      {/* a bench with snow on it, between two lamps */}
      <g fill="#060A16">
        <rect x="588" y={GROUND - 20} width="74" height="4" rx="1" />
        <rect x="588" y={GROUND - 34} width="74" height="3" rx="1" />
        <rect x="588" y={GROUND - 28} width="74" height="3" rx="1" />
        <rect x="592" y={GROUND - 34} width="3" height="34" />
        <rect x="655" y={GROUND - 34} width="3" height="34" />
      </g>
      <path d={`M586 ${GROUND - 21} q37 -5 78 0 v2 h-78 z M586 ${GROUND - 35} q37 -4 78 0 v2 h-78 z`} fill="#E4ECF8" />

      {/* bare tree with snow along its branches (left) */}
      <g fill="none" strokeLinecap="round">
        <g stroke="#060A16">
          <path d={`M62 ${GROUND} C 66 200 58 160 70 118`} strokeWidth="9" />
          <path d="M68 160 C 96 140 118 132 142 104" strokeWidth="4.5" />
          <path d="M66 140 C 44 120 34 104 20 86" strokeWidth="4" />
          <path d="M70 120 C 76 96 92 80 96 58" strokeWidth="3.5" />
          <path d="M112 128 C 126 126 138 128 154 122" strokeWidth="2.2" />
          <path d="M34 106 C 30 94 18 92 8 94" strokeWidth="2" />
          <path d="M88 82 C 100 74 112 74 122 66" strokeWidth="2" />
        </g>
        <g stroke="#EAF1FB" opacity=".85">
          <path d="M70 158 C 96 138 118 130 140 102" strokeWidth="1.8" />
          <path d="M64 138 C 44 118 34 102 22 85" strokeWidth="1.6" />
          <path d="M70 118 C 76 94 92 78 95 57" strokeWidth="1.4" />
        </g>
      </g>

      {/* decorated pine (right) */}
      <g>
        <path d={`M1352 70 L1310 140 h18 L1290 190 h20 L1270 ${GROUND - 4} h164 L1394 190 h20 L1376 140 h18 Z`} fill="#0A1A2A" />
        <path d="M1352 70 L1318 128 q34 -8 68 0 Z M1300 182 q52 -12 104 0 l-8 -12 q-44 -8 -88 0 Z" fill="#E4ECF8" opacity=".9" />
        {[
          [1340, 120, "#FFD27A"], [1364, 132, "#FF7A7A"], [1326, 160, "#7FD1FF"], [1352, 170, "#FFD27A"],
          [1380, 162, "#FF7A7A"], [1308, 210, "#FFD27A"], [1336, 218, "#7FD1FF"], [1366, 214, "#FFD27A"],
          [1396, 206, "#FF7A7A"], [1290, 236, "#7FD1FF"], [1322, 242, "#FF7A7A"], [1352, 238, "#FFD27A"],
          [1384, 240, "#7FD1FF"], [1412, 234, "#FFD27A"],
        ].map(([x, y, c]) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="2.4" fill={c as string} className="city-light" />
        ))}
        <path d="M1352 52 l4 9 l10 1 l-8 6 l3 10 l-9 -6 l-9 6 l3 -10 l-8 -6 l10 -1 z" fill="#FFE08A" />
      </g>
    </svg>
  );
}
