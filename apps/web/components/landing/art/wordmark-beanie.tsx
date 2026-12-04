// The knitted beanie on the wordmark's "o" (the mascot logo's blue beanie, with </> on its band and
// a pom-pom), tipped to one side. Decorative.
export function WordmarkBeanie() {
  return (
    <svg className="wordmark-beanie" viewBox="14 -70 120 98" aria-hidden="true" focusable="false">
      <defs>
        <clipPath id="beanie-dome">
          <path d="M26 8 C 26 -44 114 -44 114 8 Z" />
        </clipPath>
      </defs>
      <g transform="rotate(18 70 4)">
        <path d="M26 8 C 26 -44 114 -44 114 8 Z" fill="#2F62E6" stroke="#0B1530" strokeWidth="2.5" />
        <g clipPath="url(#beanie-dome)" stroke="#2350C8" strokeWidth="3">
          {[34, 46, 58, 70, 82, 94, 106].map((x) => (
            <path key={x} d={`M${x} 10 C ${x + (x - 70) * 0.15} -10 ${x + (x - 70) * 0.25} -26 70 -40`} fill="none" />
          ))}
        </g>
        <rect x="20" y="-2" width="100" height="24" rx="11" fill="#1F48C4" stroke="#0B1530" strokeWidth="2.5" />
        <g stroke="#173BA8" strokeWidth="2.2">
          {Array.from({ length: 15 }, (_, i) => (
            <path key={i} d={`M${27 + i * 6.2} 2 v16`} />
          ))}
        </g>
        <text x="70" y="15.5" textAnchor="middle" fontFamily="ui-monospace, monospace" fontSize="14" fontWeight="800" letterSpacing="0" fill="#FFFFFF">
          {"</>"}
        </text>
        <g fill="#F3F6FD" stroke="#0B1530" strokeWidth="2">
          <circle cx="70" cy="-46" r="13" />
        </g>
        <g fill="#F3F6FD">
          <circle cx="60" cy="-50" r="7" />
          <circle cx="80" cy="-50" r="7" />
          <circle cx="70" cy="-57" r="7" />
        </g>
      </g>
    </svg>
  );
}
