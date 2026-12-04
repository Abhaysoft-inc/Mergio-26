import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { NextRequest } from "next/server";
import { notificationCategoryInfo } from "@repo/db/notification-categories";
import { createUnsubscribeToken, verifyUnsubscribeToken } from "@repo/db/unsubscribe";
import { createUnsubscribeHandlers } from "./unsubscribe-route";

const TEST_SECRET = "test-unsubscribe-secret";

function makeInMemoryPrefsStore() {
  const emailEnabledByKey = new Map<string, boolean>([["user_secret_id_1:pr-scored", true]]);
  let updateCalls = 0;

  const handlers = createUnsubscribeHandlers({
    prisma: {} as never,
    verifyToken: (token) => verifyUnsubscribeToken(token, TEST_SECRET),
    getCategoryInfo: notificationCategoryInfo,
    updatePreferences: async (userId, updates) => {
      updateCalls += 1;
      for (const entry of updates) {
        if (typeof entry.emailEnabled === "boolean") {
          emailEnabledByKey.set(`${userId}:${entry.category}`, entry.emailEnabled);
        }
      }
      return [];
    },
  });

  return {
    handlers,
    getUpdateCalls: () => updateCalls,
    isEmailEnabled: (userId: string, category: string) =>
      emailEnabledByKey.get(`${userId}:${category}`),
  };
}

describe("GET and POST /api/v1/unsubscribe security and RFC 8058 behavior", () => {
  test("GET with a valid token renders a confirmation form without unsubscribing or exposing userId", async () => {
    const store = makeInMemoryPrefsStore();
    const token = createUnsubscribeToken("user_secret_id_1", "pr-scored", TEST_SECRET);

    const response = await store.handlers.GET(
      new NextRequest(`https://mergio.in/api/v1/unsubscribe?token=${encodeURIComponent(token)}`),
    );
    const html = await response.text();

    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.match(response.headers.get("content-type") ?? "", /text\/html/);
    assert.equal(store.getUpdateCalls(), 0);
    assert.equal(store.isEmailEnabled("user_secret_id_1", "pr-scored"), true);
    assert.match(html, /<form method="post" action="\/api\/v1\/unsubscribe"/);
    assert.match(html, /Confirm unsubscribe/);
    assert.match(html, /Pull request scored/);
    assert.doesNotMatch(html, /user_secret_id_1/);
  });

  test("email scanner prefetching GET repeatedly does not unsubscribe the user", async () => {
    const store = makeInMemoryPrefsStore();
    const token = createUnsubscribeToken("user_secret_id_1", "pr-scored", TEST_SECRET);

    for (let i = 0; i < 3; i += 1) {
      const response = await store.handlers.GET(
        new NextRequest(`https://mergio.in/api/v1/unsubscribe?token=${encodeURIComponent(token)}`),
      );
      assert.equal(response.status, 200);
    }

    assert.equal(store.getUpdateCalls(), 0);
    assert.equal(store.isEmailEnabled("user_secret_id_1", "pr-scored"), true);
  });

  test("GET rejects missing or invalid tokens safely without updating preferences", async () => {
    const store = makeInMemoryPrefsStore();

    const missing = await store.handlers.GET(
      new NextRequest("https://mergio.in/api/v1/unsubscribe"),
    );
    assert.equal(missing.status, 400);

    const invalid = await store.handlers.GET(
      new NextRequest("https://mergio.in/api/v1/unsubscribe?token=tampered.token"),
    );
    assert.equal(invalid.status, 400);
    assert.equal(store.getUpdateCalls(), 0);
  });

  test("POST from the confirmation HTML form unsubscribes and renders confirmation HTML", async () => {
    const store = makeInMemoryPrefsStore();
    const token = createUnsubscribeToken("user_secret_id_1", "pr-scored", TEST_SECRET);

    const response = await store.handlers.POST(
      new NextRequest("https://mergio.in/api/v1/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ token, confirm: "1" }).toString(),
      }),
    );
    const html = await response.text();

    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type") ?? "", /text\/html/);
    assert.match(html, /Unsubscribed/);
    assert.equal(store.getUpdateCalls(), 1);
    assert.equal(store.isEmailEnabled("user_secret_id_1", "pr-scored"), false);
  });

  test("POST supports RFC 8058 List-Unsubscribe=One-Click and remains idempotent on repeat calls", async () => {
    const store = makeInMemoryPrefsStore();
    const token = createUnsubscribeToken("user_secret_id_1", "pr-scored", TEST_SECRET);

    for (let i = 0; i < 2; i += 1) {
      const response = await store.handlers.POST(
        new NextRequest(`https://mergio.in/api/v1/unsubscribe?token=${encodeURIComponent(token)}`, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "List-Unsubscribe=One-Click",
        }),
      );
      const body = (await response.json()) as { ok: boolean; category: string };
      assert.equal(response.status, 200);
      assert.deepEqual(body, { ok: true, category: "pr-scored" });
    }

    assert.equal(store.getUpdateCalls(), 2);
    assert.equal(store.isEmailEnabled("user_secret_id_1", "pr-scored"), false);
  });

  test("POST rejects invalid tokens safely with 400 without mutating preferences", async () => {
    const store = makeInMemoryPrefsStore();

    const response = await store.handlers.POST(
      new NextRequest("https://mergio.in/api/v1/unsubscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: "bad.token" }),
      }),
    );
    const body = (await response.json()) as { error: { message: string } };

    assert.equal(response.status, 400);
    assert.ok(body.error.message);
    assert.equal(store.getUpdateCalls(), 0);
    assert.equal(store.isEmailEnabled("user_secret_id_1", "pr-scored"), true);
  });
});
