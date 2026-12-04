import assert from "node:assert/strict";
import { describe, test } from "node:test";
import {
  buildUnsubscribeUrl,
  createUnsubscribeToken,
  resolveAppBaseUrl,
  resolveUnsubscribeBaseUrl,
  resolveUnsubscribeSecret,
  verifyUnsubscribeToken,
} from "./unsubscribe";
import {
  getNotificationPreferences,
  updateNotificationPreferences,
  type NotificationDbClient,
} from "./notifications";
import type { NotificationPreference } from "./index";

const TEST_SECRET = "test-secret-for-unsubscribe-hmac-32chars";

describe("HMAC unsubscribe tokens", () => {
  test("creates and verifies a category-specific token without exposing raw userId in URL", () => {
    const userId = "user_secret_123";
    const token = createUnsubscribeToken(userId, "pr-scored", TEST_SECRET);
    const url = buildUnsubscribeUrl(userId, "pr-scored", {
      baseUrl: "https://mergio.in",
      secret: TEST_SECRET,
    });

    assert.equal(url.includes(userId), false);
    assert.match(url, /^https:\/\/mergio\.in\/api\/v1\/unsubscribe\?token=/);

    const verified = verifyUnsubscribeToken(token, TEST_SECRET);
    assert.deepEqual(verified, { ok: true, userId, category: "pr-scored" });
  });

  test("rejects tampered signatures, tampered payloads, and wrong secrets", () => {
    const token = createUnsubscribeToken("user_1", "project-status", TEST_SECRET);
    const [payload, sig] = token.split(".");
    assert.ok(payload && sig);

    // Tamper payload (flip a character)
    const badPayload = `${payload.slice(0, -1)}${payload.endsWith("A") ? "B" : "A"}.${sig}`;
    assert.equal(verifyUnsubscribeToken(badPayload, TEST_SECRET).ok, false);

    // Tamper signature
    const badSig = `${payload}.${sig.slice(0, -1)}${sig.endsWith("A") ? "B" : "A"}`;
    assert.equal(verifyUnsubscribeToken(badSig, TEST_SECRET).ok, false);

    // Wrong secret
    assert.equal(verifyUnsubscribeToken(token, "wrong-secret").ok, false);

    // Malformed
    assert.equal(verifyUnsubscribeToken("not-a-valid-token", TEST_SECRET).ok, false);
  });

  test("rejects unknown or non-email categories in tokens", () => {
    assert.throws(
      () => createUnsubscribeToken("user_1", "unknown-cat" as never, TEST_SECRET),
      /does not support email/,
    );
  });

  test("unsubscribing from one category leaves other email categories enabled", async () => {
    const store = new Map<string, NotificationPreference>();
    let seq = 0;
    const client = {
      notification: { async create() { throw new Error("unused"); } },
      notificationPreference: {
        async findMany(args: { where: { userId: string } }) {
          return [...store.values()].filter((r) => r.userId === args.where.userId);
        },
        async findUnique(args: { where: { userId_category: { userId: string; category: string } } }) {
          return store.get(`${args.where.userId_category.userId}:${args.where.userId_category.category}`) ?? null;
        },
        async upsert(args: {
          where: { userId_category: { userId: string; category: string } };
          create: { userId: string; category: string; inAppEnabled: boolean; emailEnabled: boolean };
          update: { inAppEnabled: boolean; emailEnabled: boolean };
        }) {
          const key = `${args.where.userId_category.userId}:${args.where.userId_category.category}`;
          const prev = store.get(key);
          const row: NotificationPreference = prev
            ? { ...prev, inAppEnabled: args.update.inAppEnabled, emailEnabled: args.update.emailEnabled, updatedAt: new Date() }
            : { id: `p_${++seq}`, ...args.create, updatedAt: new Date() };
          store.set(key, row);
          return row;
        },
      },
    } as unknown as NotificationDbClient;

    const token = createUnsubscribeToken("user_1", "pr-scored", TEST_SECRET);
    const verified = verifyUnsubscribeToken(token, TEST_SECRET);
    assert.equal(verified.ok, true);
    if (!verified.ok) return;

    await updateNotificationPreferences(
      verified.userId,
      [{ category: verified.category, emailEnabled: false }],
      client,
    );

    const prefs = await getNotificationPreferences("user_1", client);
    assert.equal(prefs.find((p) => p.key === "pr-scored")?.emailEnabled, false);
    assert.equal(prefs.find((p) => p.key === "pr-scored")?.inAppEnabled, true);
    assert.equal(prefs.find((p) => p.key === "project-status")?.emailEnabled, true);
    assert.equal(prefs.find((p) => p.key === "badge-earned")?.emailEnabled, true);
  });

  test("resolves unsubscribe secret and web base URL consistently across empty/super-admin envs", () => {
    const saved = {
      NOTIFICATION_UNSUBSCRIBE_SECRET: process.env.NOTIFICATION_UNSUBSCRIBE_SECRET,
      BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET,
      EMAIL_UNSUBSCRIBE_BASE_URL: process.env.EMAIL_UNSUBSCRIBE_BASE_URL,
      NEXT_PUBLIC_WEB_URL: process.env.NEXT_PUBLIC_WEB_URL,
      BETTER_AUTH_URL: process.env.BETTER_AUTH_URL,
    };
    try {
      process.env.NOTIFICATION_UNSUBSCRIBE_SECRET = "  ";
      process.env.BETTER_AUTH_SECRET = "fallback-auth-secret";
      assert.equal(resolveUnsubscribeSecret(), "fallback-auth-secret");

      delete process.env.EMAIL_UNSUBSCRIBE_BASE_URL;
      process.env.NEXT_PUBLIC_WEB_URL = "https://mergio.in/";
      process.env.BETTER_AUTH_URL = "https://admin.mergio.in";
      assert.equal(resolveUnsubscribeBaseUrl(), "https://mergio.in");
      assert.equal(resolveAppBaseUrl(), "https://mergio.in");

      process.env.NEXT_PUBLIC_WEB_URL = "";
      process.env.BETTER_AUTH_URL = "not-a-url";
      assert.equal(resolveUnsubscribeBaseUrl(), null);
      assert.throws(() => buildUnsubscribeUrl("user_1", "pr-scored", { secret: TEST_SECRET }));
    } finally {
      for (const [key, value] of Object.entries(saved)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
      }
    }
  });
});
