import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { unsubscribeToken } from "@repo/email";
import {
  createEmailUnsubscribeLink,
  createEmailUnsubscribeToken,
  resolveGlobalUnsubscribeSecret,
  validUnsubscribe,
} from "./email-unsubscribe";

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const prev: Record<string, string | undefined> = {};
  for (const [key, val] of Object.entries(vars)) {
    prev[key] = process.env[key];
    if (val === undefined) delete process.env[key];
    else process.env[key] = val;
  }
  try {
    fn();
  } finally {
    for (const [key, val] of Object.entries(prev)) {
      if (val === undefined) delete process.env[key];
      else process.env[key] = val;
    }
  }
}

describe("global unsubscribe secret selection and token verification", () => {
  test("verifies tokens signed with NOTIFICATION_UNSUBSCRIBE_SECRET across generation and verification", () => {
    withEnv(
      {
        NOTIFICATION_UNSUBSCRIBE_SECRET: "notif-secret-32-chars-minimum-key",
        BETTER_AUTH_SECRET: "different-auth-secret-32-chars-key",
      },
      () => {
        assert.equal(resolveGlobalUnsubscribeSecret(), "notif-secret-32-chars-minimum-key");

        const link = createEmailUnsubscribeLink("https://mergio.in", "User@Example.com");
        const parsed = new URL(link);
        const email = parsed.searchParams.get("email");
        const token = parsed.searchParams.get("token");

        assert.equal(email, "user@example.com");
        assert.ok(token);
        assert.equal(validUnsubscribe(email, token), true);
        assert.equal(validUnsubscribe("USER@example.com", token), true);
        assert.equal(validUnsubscribe("other@example.com", token), false);

        // Tokens signed with BETTER_AUTH_SECRET are rejected when NOTIFICATION_UNSUBSCRIBE_SECRET is active
        const wrongSecretToken = unsubscribeToken("user@example.com", "different-auth-secret-32-chars-key");
        assert.equal(validUnsubscribe("user@example.com", wrongSecretToken), false);
      },
    );
  });

  test("falls back to BETTER_AUTH_SECRET when NOTIFICATION_UNSUBSCRIBE_SECRET is absent or blank", () => {
    for (const notifSecret of [undefined, "", "   "]) {
      withEnv(
        {
          NOTIFICATION_UNSUBSCRIBE_SECRET: notifSecret,
          BETTER_AUTH_SECRET: "  auth-fallback-secret-32-chars-key  ",
        },
        () => {
          assert.equal(resolveGlobalUnsubscribeSecret(), "auth-fallback-secret-32-chars-key");
          const token = createEmailUnsubscribeToken("dev@example.com");
          assert.equal(validUnsubscribe("dev@example.com", token), true);
          assert.equal(validUnsubscribe("dev@example.com", `${token}x`), false);
        },
      );
    }
  });

  test("rejects malformed, missing, tampered, and unconfigured-secret tokens", () => {
    withEnv(
      {
        NOTIFICATION_UNSUBSCRIBE_SECRET: "notif-secret-32-chars-minimum-key",
        BETTER_AUTH_SECRET: "auth-secret-32-chars-minimum-key",
      },
      () => {
        const token = createEmailUnsubscribeToken("dev@example.com");
        assert.equal(validUnsubscribe("", token), false);
        assert.equal(validUnsubscribe(null, token), false);
        assert.equal(validUnsubscribe("dev@example.com", ""), false);
        assert.equal(validUnsubscribe("dev@example.com", null), false);
        assert.equal(validUnsubscribe("dev@example.com", "not-a-valid-hmac"), false);
      },
    );

    withEnv(
      {
        NOTIFICATION_UNSUBSCRIBE_SECRET: undefined,
        BETTER_AUTH_SECRET: undefined,
      },
      () => {
        assert.equal(resolveGlobalUnsubscribeSecret(), "");
        assert.equal(validUnsubscribe("dev@example.com", "any-token"), false);
      },
    );
  });
});
