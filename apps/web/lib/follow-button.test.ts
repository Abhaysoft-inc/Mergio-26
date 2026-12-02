import assert from "node:assert/strict";
import { describe, test } from "node:test";
import React, { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  buildFollowRequestInit,
  computeOptimisticFollowState,
  executeFollowToggle,
  followEndpointUrl,
  runSingleFlightFollowToggle,
  signedOutFollowHref,
  type FollowButtonState,
} from "./follow-button";

// tsx compiles .tsx files under @repo/typescript-config/nextjs.json ("jsx": "preserve")
// using classic React.createElement when invoked outside Next.js.
(globalThis as { React?: typeof React }).React = React;
const { FollowProjectButton } = await import("../components/projects/follow-project-button");

describe("FollowProjectButton helpers and rendering", () => {
  test("targets project ID in API endpoint and sends JSON CSRF headers/body for POST and DELETE", () => {
    assert.equal(followEndpointUrl("proj_123/abc"), "/api/v1/projects/proj_123%2Fabc/follow");
    assert.equal(followEndpointUrl("cuid_abc"), "/api/v1/projects/cuid_abc/follow");

    assert.deepEqual(buildFollowRequestInit(true), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      cache: "no-store",
    });

    assert.deepEqual(buildFollowRequestInit(false), {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: "{}",
      cache: "no-store",
    });
  });

  test("executes follow (POST) and unfollow (DELETE) using project ID and updates follower count", async () => {
    const calls: Array<{ url: string; init?: RequestInit }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      calls.push({ url, init });
      const isPost = init?.method === "POST";
      return new Response(
        JSON.stringify({
          followed: isPost,
          projectId: "proj_99",
          slug: "different-slug-unused",
          followerCount: isPost ? 5 : 4,
        }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const followRes = await executeFollowToggle(
      "proj_99",
      { followed: false, followerCount: 4 },
      fetchMock,
    );
    assert.deepEqual(followRes, {
      ok: true,
      state: { followed: true, followerCount: 5 },
    });

    const unfollowRes = await executeFollowToggle(
      "proj_99",
      { followed: true, followerCount: 5 },
      fetchMock,
    );
    assert.deepEqual(unfollowRes, {
      ok: true,
      state: { followed: false, followerCount: 4 },
    });

    assert.equal(calls.length, 2);
    assert.equal(calls[0]?.url, "/api/v1/projects/proj_99/follow");
    assert.equal(calls[0]?.init?.method, "POST");
    assert.deepEqual(calls[0]?.init?.headers, { "Content-Type": "application/json" });
    assert.equal(calls[0]?.init?.body, "{}");

    assert.equal(calls[1]?.url, "/api/v1/projects/proj_99/follow");
    assert.equal(calls[1]?.init?.method, "DELETE");
    assert.deepEqual(calls[1]?.init?.headers, { "Content-Type": "application/json" });
    assert.equal(calls[1]?.init?.body, "{}");
  });

  test("applies optimistic update immediately and prevents duplicate in-flight requests", async () => {
    let resolveFetch!: (value: Response) => void;
    let fetchCount = 0;
    const deferredFetch: typeof fetch = () => {
      fetchCount += 1;
      return new Promise<Response>((resolve) => {
        resolveFetch = resolve;
      });
    };

    const lock = { current: false };
    const events: string[] = [];
    let state: FollowButtonState = { followed: false, followerCount: 3 };
    let pending = false;

    const firstPromise = runSingleFlightFollowToggle({
      lock,
      projectId: "proj_abc",
      previous: state,
      fetchImpl: deferredFetch,
      onPendingChange: (nextPending) => {
        pending = nextPending;
        events.push(`pending:${nextPending}`);
      },
      onOptimistic: (optimistic) => {
        state = optimistic;
        events.push(`optimistic:${optimistic.followed}:${optimistic.followerCount}`);
      },
      onCommit: (committed) => {
        state = committed;
        events.push(`commit:${committed.followed}:${committed.followerCount}`);
      },
      onError: () => {
        events.push("error");
      },
    });

    assert.equal(pending, true);
    assert.deepEqual(state, { followed: true, followerCount: 4 });
    assert.equal(fetchCount, 1);

    // Duplicate click while first request is still pending must be ignored
    const duplicate = await runSingleFlightFollowToggle({
      lock,
      projectId: "proj_abc",
      previous: state,
      fetchImpl: deferredFetch,
      onPendingChange: () => events.push("dup-pending"),
      onOptimistic: () => events.push("dup-optimistic"),
      onCommit: () => events.push("dup-commit"),
      onError: () => events.push("dup-error"),
    });
    assert.equal(duplicate, null);
    assert.equal(fetchCount, 1);

    resolveFetch(
      new Response(
        JSON.stringify({ followed: true, projectId: "proj_abc", slug: "s", followerCount: 4 }),
        { status: 200 },
      ),
    );
    await firstPromise;

    assert.equal(pending, false);
    assert.equal(lock.current, false);
    assert.deepEqual(state, { followed: true, followerCount: 4 });
    assert.deepEqual(events, [
      "pending:true",
      "optimistic:true:4",
      "commit:true:4",
      "pending:false",
    ]);
  });

  test("rolls back optimistic state and reports accessible error feedback on API or network failure", async () => {
    const lock = { current: false };
    let state: FollowButtonState = { followed: true, followerCount: 7 };
    let errorMessage: string | null = null;

    const apiFailFetch: typeof fetch = async () =>
      new Response(JSON.stringify({ error: { message: "Sign in first." } }), {
        status: 401,
        headers: { "Content-Type": "application/json" },
      });

    await runSingleFlightFollowToggle({
      lock,
      projectId: "proj_fail",
      previous: state,
      fetchImpl: apiFailFetch,
      onPendingChange: () => {},
      onOptimistic: (next) => {
        state = next;
      },
      onCommit: (next) => {
        state = next;
      },
      onError: (rollback, message) => {
        state = rollback;
        errorMessage = message;
      },
    });

    assert.deepEqual(state, { followed: true, followerCount: 7 });
    assert.equal(errorMessage, "Sign in first.");

    const networkFailFetch: typeof fetch = async () => {
      throw new Error("socket hang up");
    };
    errorMessage = null;

    await runSingleFlightFollowToggle({
      lock,
      projectId: "proj_fail",
      previous: state,
      fetchImpl: networkFailFetch,
      onPendingChange: () => {},
      onOptimistic: (next) => {
        state = next;
      },
      onCommit: (next) => {
        state = next;
      },
      onError: (rollback, message) => {
        state = rollback;
        errorMessage = message;
      },
    });

    assert.deepEqual(state, { followed: true, followerCount: 7 });
    assert.equal(errorMessage, "Network error while updating follow status. Please try again.");
    assert.deepEqual(computeOptimisticFollowState({ followed: true, followerCount: 0 }), {
      followed: false,
      followerCount: 0,
    });
  });

  test("builds safe login redirect URLs and renders Follow/Following/signed-out states cleanly", () => {
    assert.equal(
      signedOutFollowHref("/projects/snowdrift"),
      "/login?next=%2Fprojects%2Fsnowdrift",
    );
    assert.equal(signedOutFollowHref("//evil.example"), "/login");
    assert.equal(signedOutFollowHref("https://evil.example"), "/login");

    const signedOutHtml = renderToStaticMarkup(
      createElement(FollowProjectButton, {
        projectId: "proj_1",
        projectName: "Snowdrift",
        initialFollowed: false,
        initialFollowerCount: 12,
        isSignedIn: false,
        returnTo: "/projects/snowdrift",
      }),
    );
    assert.match(signedOutHtml, /href="\/login\?next=%2Fprojects%2Fsnowdrift"/);
    assert.match(signedOutHtml, /Follow/);
    assert.match(signedOutHtml, /12/);

    const followingHtml = renderToStaticMarkup(
      createElement(FollowProjectButton, {
        projectId: "proj_1",
        projectName: "Snowdrift",
        initialFollowed: true,
        initialFollowerCount: 12,
        isSignedIn: true,
        returnTo: "/projects/snowdrift",
      }),
    );
    assert.match(followingHtml, /aria-pressed="true"/);
    assert.match(followingHtml, /Following/);
    assert.match(followingHtml, /12/);
  });
});
