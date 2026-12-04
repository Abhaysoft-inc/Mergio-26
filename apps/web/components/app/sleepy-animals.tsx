// Sleepy winter animals for empty states: each one dozes on a snow drift with its paws (or
// flippers, or wings) folded, while a few z's float up. Colours come from CSS variables in
// app-shell.css (.sleepy), so they suit both the night and the day theme. Decorative only.

export type SleepyAnimalName = "bear" | "penguin" | "fox" | "owl" | "seal";

export function SleepyAnimal({
  animal,
  size = 180,
}: {
  animal: SleepyAnimalName;
  size?: number;
}) {
  const Art = ART[animal];
  return (
    <svg
      className="sleepy"
      viewBox="0 0 200 170"
      width={size}
      height={(size * 170) / 200}
      aria-hidden="true"
      focusable="false"
    >
      <ellipse className="sl-shadow" cx="100" cy="160" rx="78" ry="7" />
      <path
        className="sl-snow"
        d="M16 158 C 38 138 76 134 100 136 C 128 134 164 140 184 158 C 150 166 50 166 16 158 Z"
      />
      <path className="sl-snow-shine" d="M40 148 C 60 140 84 138 100 139" />
      <g className="sl-breathe">
        <Art />
      </g>
      <Zzz />
    </svg>
  );
}

function Zzz() {
  return (
    <g className="sl-zzz">
      <text x="150" y="44" fontSize="13">z</text>
      <text x="160" y="30" fontSize="17">z</text>
      <text x="172" y="14" fontSize="21">Z</text>
    </g>
  );
}

/** Closed, sleeping eyes ("ᴗ ᴗ"), with a little lash at the outer corner. */
function SleepyEyes({ y, left, right, w = 12 }: { y: number; left: number; right: number; w?: number }) {
  const d = (x: number) => `M${x} ${y} q${w / 2} ${w / 2} ${w} 0`;
  return (
    <g className="sl-ink-line" strokeWidth="2.6" strokeLinecap="round" fill="none">
      <path d={d(left)} />
      <path d={d(right)} />
    </g>
  );
}

function Blush({ y, left, right }: { y: number; left: number; right: number }) {
  return (
    <g className="sl-blush">
      <ellipse cx={left} cy={y} rx="6.5" ry="3.6" />
      <ellipse cx={right} cy={y} rx="6.5" ry="3.6" />
    </g>
  );
}

/** Two arms crossed over the belly: an outline stroke under a fill stroke. */
function FoldedArms({
  a,
  b,
  width,
  fill = "sl-fur-line-fill",
}: {
  a: string;
  b: string;
  width: number;
  fill?: string;
}) {
  return (
    <g fill="none" strokeLinecap="round">
      <path d={a} className="sl-line-stroke" strokeWidth={width + 3} />
      <path d={a} className={fill} strokeWidth={width} />
      <path d={b} className="sl-line-stroke" strokeWidth={width + 3} />
      <path d={b} className={fill} strokeWidth={width} />
    </g>
  );
}

function Bear() {
  return (
    <>
      {/* feet */}
      <ellipse className="sl-fur" cx="74" cy="149" rx="18" ry="10" />
      <ellipse className="sl-fur" cx="126" cy="149" rx="18" ry="10" />
      <ellipse className="sl-pad" cx="74" cy="150" rx="8" ry="5" />
      <ellipse className="sl-pad" cx="126" cy="150" rx="8" ry="5" />
      {/* body and belly */}
      <ellipse className="sl-fur" cx="100" cy="110" rx="50" ry="42" />
      <ellipse className="sl-fur-light" cx="100" cy="118" rx="32" ry="28" />
      {/* head, tipped to one side in sleep */}
      <g transform="rotate(-8 100 92)">
        <circle className="sl-fur" cx="72" cy="34" r="11" />
        <circle className="sl-fur" cx="128" cy="34" r="11" />
        <circle className="sl-pad" cx="72" cy="35" r="5.5" />
        <circle className="sl-pad" cx="128" cy="35" r="5.5" />
        <ellipse className="sl-fur" cx="100" cy="60" rx="37" ry="32" />
        <ellipse className="sl-fur-light" cx="100" cy="72" rx="17" ry="12.5" />
        <path className="sl-ink" d="M93 66 q7 -4 14 0 q-2 6 -7 7 q-5 -1 -7 -7 z" />
        <path className="sl-ink-line" d="M100 73 v3 M95 77 q5 4 10 0" strokeWidth="2" strokeLinecap="round" fill="none" />
        <SleepyEyes y={56} left={77} right={111} />
        <Blush y={67} left={79} right={121} />
      </g>
      <FoldedArms a="M60 98 Q76 128 118 121" b="M140 98 Q124 132 82 126" width={19} />
    </>
  );
}

function Penguin() {
  return (
    <>
      <ellipse className="sl-beak" cx="84" cy="151" rx="13" ry="6" />
      <ellipse className="sl-beak" cx="116" cy="151" rx="13" ry="6" />
      <ellipse className="sl-dark" cx="100" cy="94" rx="44" ry="56" />
      <ellipse className="sl-fur" cx="100" cy="108" rx="31" ry="40" />
      {/* face */}
      <path
        className="sl-fur"
        d="M100 54 C 92 46 72 48 72 64 C 72 78 86 84 100 84 C 114 84 128 78 128 64 C 128 48 108 46 100 54 Z"
      />
      <SleepyEyes y={62} left={79} right={109} />
      <Blush y={72} left={82} right={118} />
      <path className="sl-beak" d="M92 70 L108 70 L100 79 Z" />
      {/* scarf */}
      <path className="sl-scarf" d="M64 86 C 80 96 120 96 136 86 L 138 96 C 120 106 80 106 62 96 Z" />
      <path className="sl-scarf" d="M118 98 L 132 98 L 128 122 L 116 120 Z" />
      <path className="sl-scarf-stripe" d="M117.5 106 L 130.5 106.5 M117 113 L 129.5 113.5" strokeWidth="2" fill="none" />
      <FoldedArms
        a="M62 104 Q80 130 114 124"
        b="M138 104 Q122 134 86 128"
        width={13}
        fill="sl-dark-stroke"
      />
    </>
  );
}

function Fox() {
  return (
    <>
      {/* tail wrapped round the front */}
      <path
        className="sl-fur"
        d="M150 118 C 184 118 186 152 150 156 L 64 158 C 46 158 46 140 64 140 L 132 140 C 146 140 150 130 150 118 Z"
      />
      <path className="sl-fur-light" d="M64 158 C 46 158 46 140 64 140 L 78 140 C 70 146 70 152 78 158 Z" />
      <ellipse className="sl-fur" cx="100" cy="112" rx="40" ry="36" />
      <ellipse className="sl-fur-light" cx="100" cy="118" rx="24" ry="24" />
      <g transform="rotate(6 100 90)">
        <path className="sl-fur" d="M70 58 L62 20 L94 44 Z" />
        <path className="sl-fur" d="M130 58 L138 20 L106 44 Z" />
        <path className="sl-pad" d="M71 52 L67 30 L86 45 Z" />
        <path className="sl-pad" d="M129 52 L133 30 L114 45 Z" />
        <path className="sl-fur" d="M64 62 C 64 40 136 40 136 62 C 136 80 116 96 100 98 C 84 96 64 80 64 62 Z" />
        <path className="sl-fur-light" d="M84 76 C 90 70 110 70 116 76 C 112 88 106 96 100 97 C 94 96 88 88 84 76 Z" />
        <ellipse className="sl-ink" cx="100" cy="92" rx="4.5" ry="3.4" />
        <SleepyEyes y={66} left={76} right={112} />
        <Blush y={77} left={78} right={122} />
      </g>
      <FoldedArms a="M68 100 Q80 124 114 120" b="M132 100 Q120 128 86 124" width={13} />
    </>
  );
}

function Owl() {
  return (
    <>
      <g className="sl-beak">
        <ellipse cx="86" cy="149" rx="8" ry="5" />
        <ellipse cx="114" cy="149" rx="8" ry="5" />
      </g>
      <path
        className="sl-fur"
        d="M100 32 C 62 32 54 66 54 96 C 54 130 72 150 100 150 C 128 150 146 130 146 96 C 146 66 138 32 100 32 Z"
      />
      {/* ear tufts */}
      <path className="sl-fur" d="M64 50 L60 28 L80 40 Z" />
      <path className="sl-fur" d="M136 50 L140 28 L120 40 Z" />
      {/* facial disc */}
      <path
        className="sl-fur-light"
        d="M100 50 C 88 40 66 44 66 64 C 66 80 82 86 100 82 C 118 86 134 80 134 64 C 134 44 112 40 100 50 Z"
      />
      <SleepyEyes y={62} left={76} right={110} w={14} />
      <Blush y={74} left={78} right={122} />
      <path className="sl-ink" d="M95 68 L105 68 L100 77 Z" />
      {/* speckles */}
      <g className="sl-ink-line" strokeWidth="2" strokeLinecap="round" fill="none" opacity=".35">
        <path d="M86 100 l4 3 l4 -3" />
        <path d="M106 100 l4 3 l4 -3" />
        <path d="M96 112 l4 3 l4 -3" />
        <path d="M80 122 l4 3 l4 -3" />
        <path d="M112 122 l4 3 l4 -3" />
      </g>
      {/* wings folded across the front */}
      <path className="sl-shade sl-line" d="M56 86 C 54 128 80 142 122 132 C 96 126 70 112 56 86 Z" />
      <path className="sl-shade sl-line" d="M144 86 C 146 128 120 144 78 136 C 104 128 130 112 144 86 Z" />
    </>
  );
}

function Seal() {
  return (
    <>
      {/* lying on its back on the drift, flippers folded */}
      <path className="sl-fur" d="M40 132 C 40 108 70 98 108 100 C 146 100 168 112 172 128 C 174 140 150 148 108 148 C 64 148 40 146 40 132 Z" />
      <path className="sl-fur" d="M164 122 L188 106 L186 126 L190 140 L168 136 Z" />
      <ellipse className="sl-fur-light" cx="110" cy="126" rx="40" ry="16" />
      <g transform="rotate(-6 60 110)">
        <circle className="sl-fur" cx="58" cy="104" r="28" />
        <ellipse className="sl-fur-light" cx="48" cy="114" rx="12" ry="9" />
        <ellipse className="sl-ink" cx="44" cy="109" rx="4" ry="3" />
        <path className="sl-ink-line" d="M44 112 v3 M40 116 q4 3 8 0" strokeWidth="1.8" strokeLinecap="round" fill="none" />
        <g className="sl-ink-line" strokeWidth="1.2" strokeLinecap="round" opacity=".5">
          <path d="M34 112 l-10 -2 M34 116 l-10 2 M56 112 l10 -2 M56 116 l10 2" />
        </g>
        <SleepyEyes y={98} left={38} right={58} w={10} />
        <Blush y={106} left={36} right={66} />
      </g>
      <FoldedArms a="M94 121 Q106 113 120 118" b="M128 114 Q118 126 102 124" width={10} />
    </>
  );
}

const ART: Record<SleepyAnimalName, () => React.ReactNode> = {
  bear: Bear,
  penguin: Penguin,
  fox: Fox,
  owl: Owl,
  seal: Seal,
};
