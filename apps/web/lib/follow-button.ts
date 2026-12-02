import { loginPath } from "./login-redirect";

export type FollowButtonState = {
  followed: boolean;
  followerCount: number;
};

export type FollowApiSuccess = {
  followed: boolean;
  projectId: string;
  slug: string;
  followerCount: number;
};

export type FollowToggleResult =
  | { ok: true; state: FollowButtonState }
  | { ok: false; rollback: FollowButtonState; message: string };

/** Builds the follow endpoint URL using the global project ID (never slug). */
export function followEndpointUrl(projectId: string): string {
  return `/api/v1/projects/${encodeURIComponent(projectId)}/follow`;
}

/** Builds a safe login redirect URL returning to the current project or catalog page. */
export function signedOutFollowHref(returnTo?: string): string {
  return loginPath(returnTo);
}

/** Computes the immediate optimistic state when toggling follow status. */
export function computeOptimisticFollowState(current: FollowButtonState): FollowButtonState {
  const nextFollowed = !current.followed;
  const delta = nextFollowed ? 1 : -1;
  return {
    followed: nextFollowed,
    followerCount: Math.max(0, current.followerCount + delta),
  };
}

/** Builds the RequestInit matching Mergio's JSON CSRF convention for POST and DELETE. */
export function buildFollowRequestInit(nextFollowed: boolean): RequestInit {
  return {
    method: nextFollowed ? "POST" : "DELETE",
    headers: {
      "Content-Type": "application/json",
    },
    body: "{}",
    cache: "no-store",
  };
}

/**
 * Sends a follow/unfollow request using `projectId` and returns either the confirmed
 * server state or a rollback payload with a user-facing error message.
 */
export async function executeFollowToggle(
  projectId: string,
  previous: FollowButtonState,
  fetchImpl: typeof fetch = fetch,
): Promise<FollowToggleResult> {
  const optimistic = computeOptimisticFollowState(previous);
  try {
    const response = await fetchImpl(
      followEndpointUrl(projectId),
      buildFollowRequestInit(optimistic.followed),
    );

    let payload: Partial<FollowApiSuccess> & { error?: { message?: string } } = {};
    try {
      payload = (await response.json()) as typeof payload;
    } catch {
      payload = {};
    }

    if (!response.ok) {
      const message =
        typeof payload.error?.message === "string" && payload.error.message.trim()
          ? payload.error.message
          : "Couldn't update follow status. Please try again.";
      return {
        ok: false,
        rollback: previous,
        message,
      };
    }

    return {
      ok: true,
      state: {
        followed:
          typeof payload.followed === "boolean" ? payload.followed : optimistic.followed,
        followerCount:
          typeof payload.followerCount === "number" && payload.followerCount >= 0
            ? payload.followerCount
            : optimistic.followerCount,
      },
    };
  } catch {
    return {
      ok: false,
      rollback: previous,
      message: "Network error while updating follow status. Please try again.",
    };
  }
}

export type FollowLock = { current: boolean };

/**
 * Single-flight follow toggle coordinator shared by FollowProjectButton and unit tests.
 * Prevents duplicate requests while one is pending and drives optimistic updates/rollback.
 */
export async function runSingleFlightFollowToggle(options: {
  lock: FollowLock;
  projectId: string;
  previous: FollowButtonState;
  fetchImpl?: typeof fetch;
  onPendingChange: (pending: boolean) => void;
  onOptimistic: (next: FollowButtonState) => void;
  onCommit: (next: FollowButtonState) => void;
  onError: (rollback: FollowButtonState, message: string) => void;
}): Promise<FollowToggleResult | null> {
  if (options.lock.current) return null;
  options.lock.current = true;

  const optimistic = computeOptimisticFollowState(options.previous);
  options.onPendingChange(true);
  options.onOptimistic(optimistic);

  try {
    const result = await executeFollowToggle(
      options.projectId,
      options.previous,
      options.fetchImpl ?? fetch,
    );
    if (result.ok) {
      options.onCommit(result.state);
    } else {
      options.onError(result.rollback, result.message);
    }
    return result;
  } finally {
    options.lock.current = false;
    options.onPendingChange(false);
  }
}
