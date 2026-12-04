"use client";

import { useState } from "react";
import { ownerAvatar } from "@/lib/projects";

// The project's own logo if it set one, otherwise its first repo owner's GitHub avatar. Falls
// back to the project's initial when there is neither, or the image fails to load.
export function ProjectLogo({
  logoUrl,
  owner,
  name,
  size = 56,
}: {
  logoUrl: string | null;
  owner: string | undefined;
  name: string;
  size?: number;
}) {
  const src = logoUrl ?? (owner ? ownerAvatar(owner) : null);
  const [failed, setFailed] = useState<string | null>(null);
  const box = "flex-none rounded-xl border border-(color:--border-strong) bg-(color:--surface-2)";
  return src && failed !== src ? (
    // eslint-disable-next-line @next/next/no-img-element -- remote logo or GitHub avatar, no loader configured
    <img
      src={src}
      alt=""
      width={size}
      height={size}
      className={`${box} object-cover`}
      style={{ width: size, height: size }}
      onError={() => setFailed(src)}
      // An image that failed before hydration never fires onError, so check once it's attached.
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) setFailed(src);
      }}
    />
  ) : (
    <span
      aria-hidden="true"
      className={`${box} grid place-items-center font-semibold text-(color:--ice)`}
      style={{ width: size, height: size, fontSize: Math.round(size * 0.42) }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}
