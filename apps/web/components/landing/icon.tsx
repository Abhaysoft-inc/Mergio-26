import { BrandLogo } from "@/components/site/brand-logo";

export type IconName =
  | "flake"
  | "github"
  | "check"
  | "chev"
  | "merge"
  | "pr"
  | "repo"
  | "issue"
  | "mentor"
  | "trophy"
  | "calendar"
  | "clock"
  | "sprout"
  | "chart"
  | "award"
  | "help"
  | "bell"
  | "megaphone";

// Renders an icon from the shared sprite in <IconSprite />. "flake" is Mergio's mark, so it draws
// the mascot logo instead (a little taller than the box, since the bear is narrower than square).
export function Icon({
  name,
  size,
  className,
}: {
  name: IconName;
  size: number;
  className?: string;
}) {
  if (name === "flake") {
    return <BrandLogo height={Math.round(size * 1.4)} className={`icon-logo${className ? ` ${className}` : ""}`} />;
  }
  return (
    <svg className={className} width={size} height={size} aria-hidden="true">
      <use href={`#i-${name}`} />
    </svg>
  );
}
