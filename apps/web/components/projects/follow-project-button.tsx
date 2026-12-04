"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import {
  runSingleFlightFollowToggle,
  signedOutFollowHref,
  type FollowButtonState,
} from "../../lib/follow-button";
import { Icon } from "../landing/icon";

export type FollowProjectButtonProps = {
  projectId: string;
  projectName?: string;
  initialFollowed: boolean;
  initialFollowerCount: number;
  isSignedIn: boolean;
  /** Safe relative URL to return to after logging in (e.g. "/projects/mergio"). */
  returnTo?: string;
  compact?: boolean;
  className?: string;
};

/**
 * Interactive Follow/Following toggle with optimistic count updates, single-flight
 * request locking (`inFlightRef`), and rollback on API failure. Redirects signed-out
 * visitors to `/login` with a safe relative `returnTo` path.
 */
export function FollowProjectButton({
  projectId,
  projectName,
  initialFollowed,
  initialFollowerCount,
  isSignedIn,
  returnTo = "/projects",
  compact = false,
  className = "",
}: FollowProjectButtonProps) {
  const [override, setOverride] = useState<{
    baseFollowed: boolean;
    baseCount: number;
    state: FollowButtonState;
  } | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  const current: FollowButtonState =
    override &&
    override.baseFollowed === initialFollowed &&
    override.baseCount === initialFollowerCount
      ? override.state
      : {
          followed: initialFollowed,
          followerCount: initialFollowerCount,
        };

  function commitState(next: FollowButtonState) {
    setOverride({
      baseFollowed: initialFollowed,
      baseCount: initialFollowerCount,
      state: next,
    });
  }

  async function handleToggle() {
    if (pending) return;
    await runSingleFlightFollowToggle({
      lock: inFlightRef,
      projectId,
      previous: current,
      onPendingChange: setPending,
      onOptimistic: (optimistic) => {
        setError(null);
        commitState(optimistic);
      },
      onCommit: commitState,
      onError: (rollback, message) => {
        commitState(rollback);
        setError(message);
      },
    });
  }

  const label = projectName ? `${current.followed ? "Unfollow" : "Follow"} ${projectName}` : undefined;
  const sizeClass = compact ? "btn-sm px-3 py-1.5 text-xs" : "btn-sm";
  const toneClass = current.followed
    ? "border-(color:--ice) bg-(color:--ice-soft) text-(color:--text)"
    : "btn-ghost";

  if (!isSignedIn) {
    return (
      <div className={`inline-flex flex-col items-end gap-1 ${className}`}>
        <Link
          href={signedOutFollowHref(returnTo)}
          className={`btn ${sizeClass} btn-ghost inline-flex items-center gap-2`}
          aria-label={projectName ? `Sign in to follow ${projectName}` : "Sign in to follow project"}
        >
          <span>Follow</span>
          <span className="rounded-full border border-(color:--border-strong) px-1.5 py-0.5 font-mono text-[11px] leading-none text-(color:--muted)">
            {current.followerCount}
          </span>
        </Link>
      </div>
    );
  }

  return (
    <div className={`inline-flex flex-col items-end gap-1 ${className}`}>
      <button
        type="button"
        onClick={handleToggle}
        disabled={pending}
        aria-pressed={current.followed}
        aria-busy={pending}
        aria-label={label}
        className={`btn ${sizeClass} ${toneClass} inline-flex items-center gap-2 transition-colors disabled:cursor-wait disabled:opacity-75`}
      >
        {pending ? (
          <span
            className="size-3 animate-spin rounded-full border-2 border-current border-t-transparent"
            aria-hidden="true"
          />
        ) : current.followed ? (
          <Icon name="check" size={14} className="text-(color:--ice)" />
        ) : null}
        <span>{current.followed ? "Following" : "Follow"}</span>
        <span className="rounded-full border border-(color:--border-strong) px-1.5 py-0.5 font-mono text-[11px] leading-none text-(color:--muted)">
          {current.followerCount}
        </span>
      </button>
      {error && (
        <p role="alert" aria-live="polite" className="m-0 text-right text-xs text-[#E5484D]">
          {error}
        </p>
      )}
    </div>
  );
}
