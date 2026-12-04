import Image from "next/image";

// Mergio's mascot logo: a polar bear coding in a beanie and scarf (public/logo.png, 218 x 256).
// Decorative next to the "Mergio" wordmark, so the alt text is empty; pass `label` where it stands
// alone.
export function BrandLogo({
  height = 32,
  className = "brand-logo",
  label,
  eager,
}: {
  height?: number;
  className?: string;
  label?: string;
  /** Above the fold (the top bar): load it straight away. */
  eager?: boolean;
}) {
  return (
    <Image
      src="/logo.png"
      alt={label ?? ""}
      width={Math.round((height * 218) / 256)}
      height={height}
      className={className}
      loading={eager ? "eager" : "lazy"}
    />
  );
}
