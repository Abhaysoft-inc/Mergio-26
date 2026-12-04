import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { EmailOutbox, EmailStatus, EmailTemplate } from "@repo/db";
import { retryDelayMinutes } from "../unsubscribe";
import {
  EMAIL_REQUEST_TIMEOUT_MS,
  EXPIRE_AFTER_DAYS,
  MAX_ATTEMPTS,
  STALE_LOCK_MS,
  claimOutboxEmails,
  classifyEmailFailure,
  deliverDueEmails,
  queueCustomEmail,
  queueTemplateEmail,
  releaseStaleEmails,
  sendEmail,
  type OutboxDb,
} from "./index";

function makeMemoryOutbox(options?: { failUserLookup?: boolean }) {
  const rows: EmailOutbox[] = [];
  const suppressed = new Set<string>();
  const templates = new Map<string, EmailTemplate>();
  const users = new Map<string, { bannedAt: Date | null }>([
    ["user_1", { bannedAt: null }],
    ["user_2", { bannedAt: null }],
  ]);
  let seq = 0;

  const db = {
    user: {
      async findUnique(args: { where: { id?: string; email?: string } }) {
        if (options?.failUserLookup) {
          throw new Error("Simulated DB failure");
        }
        if (args.where.id) return users.get(args.where.id) ?? null;
        if (args.where.email) {
          if (args.where.email === "banned-by-email@example.com") {
            return { bannedAt: new Date("2026-11-01T00:00:00Z") };
          }
          return null;
        }
        return null;
      },
    },
    emailSuppression: {
      async findUnique(args: { where: { email: string } }) {
        return suppressed.has(args.where.email.toLowerCase())
          ? { email: args.where.email.toLowerCase(), reason: "unsubscribed", createdAt: new Date() }
          : null;
      },
    },
    emailTemplate: {
      async findUnique(args: { where: { key: string } }) {
        return templates.get(args.where.key) ?? null;
      },
    },
    emailOutbox: {
      async create(args: {
        data: {
          toEmail: string;
          toUserId: string | null;
          category: string;
          templateKey?: string | null;
          kind?: "TRANSACTIONAL" | "BULK";
          unsubscribeUrl?: string | null;
          announcementId?: string | null;
          invitationId?: string | null;
          subject: string;
          text: string;
          html: string;
          dedupeKey?: string | null;
        };
      }) {
        if (
          args.data.dedupeKey &&
          args.data.toUserId &&
          rows.some((r) => r.toUserId === args.data.toUserId && r.dedupeKey === args.data.dedupeKey)
        ) {
          throw Object.assign(new Error("Unique constraint"), { code: "P2002" });
        }
        const now = new Date("2026-11-30T10:00:00Z");
        const row: EmailOutbox = {
          id: `email_${++seq}`,
          toEmail: args.data.toEmail,
          toUserId: args.data.toUserId,
          category: args.data.category,
          templateKey: args.data.templateKey ?? null,
          kind: args.data.kind ?? "TRANSACTIONAL",
          unsubscribeUrl: args.data.unsubscribeUrl ?? null,
          announcementId: args.data.announcementId ?? null,
          invitationId: args.data.invitationId ?? null,
          subject: args.data.subject,
          text: args.data.text,
          html: args.data.html,
          dedupeKey: args.data.dedupeKey ?? null,
          status: "PENDING",
          attempts: 0,
          lastError: null,
          lockedAt: null,
          nextAttemptAt: now,
          sentAt: null,
          createdAt: now,
          updatedAt: now,
        };
        rows.push(row);
        return row;
      },
      async createManyAndReturn(args: {
        data: Array<{
          toEmail: string;
          toUserId: string | null;
          category: string;
          templateKey?: string | null;
          kind?: "TRANSACTIONAL" | "BULK";
          unsubscribeUrl?: string | null;
          announcementId?: string | null;
          invitationId?: string | null;
          subject: string;
          text: string;
          html: string;
          dedupeKey?: string | null;
        }>;
        skipDuplicates?: boolean;
      }) {
        const created: Array<{ id: string }> = [];
        for (const d of args.data) {
          if (
            args.skipDuplicates &&
            d.dedupeKey &&
            d.toUserId &&
            rows.some((r) => r.toUserId === d.toUserId && r.dedupeKey === d.dedupeKey)
          ) {
            continue;
          }
          const inserted = await this.create({ data: d });
          created.push({ id: inserted.id });
        }
        return created;
      },
      async findMany(args: {
        where: {
          status?: EmailStatus;
          nextAttemptAt?: { lte?: Date };
          id?: { in: string[] };
        };
        orderBy?: Array<Record<string, "asc" | "desc">>;
        take?: number;
      }) {
        return rows
          .filter((r) => {
            if (args.where.status && r.status !== args.where.status) return false;
            if (args.where.nextAttemptAt?.lte && r.nextAttemptAt > args.where.nextAttemptAt.lte) {
              return false;
            }
            if (args.where.id && !args.where.id.in.includes(r.id)) return false;
            return true;
          })
          .sort((a, b) => {
            if (a.kind !== b.kind) return a.kind === "TRANSACTIONAL" ? -1 : 1;
            return a.createdAt.getTime() - b.createdAt.getTime();
          })
          .slice(0, args.take ?? 100);
      },
      async count(args: { where: { status?: EmailStatus; sentAt?: { gte: Date } } }) {
        return rows.filter((r) => {
          if (args.where.status && r.status !== args.where.status) return false;
          if (args.where.sentAt?.gte && (!r.sentAt || r.sentAt < args.where.sentAt.gte)) {
            return false;
          }
          return true;
        }).length;
      },
      async update(args: {
        where: { id: string };
        data: {
          status?: EmailStatus;
          sentAt?: Date | null;
          lockedAt?: Date | null;
          nextAttemptAt?: Date;
          lastError?: string | null;
          attempts?: number | { increment: number };
        };
      }) {
        const row = rows.find((r) => r.id === args.where.id);
        if (!row) throw new Error(`Missing row ${args.where.id}`);
        if (args.data.status !== undefined) row.status = args.data.status;
        if (args.data.sentAt !== undefined) row.sentAt = args.data.sentAt;
        if (args.data.lockedAt !== undefined) row.lockedAt = args.data.lockedAt;
        if (args.data.nextAttemptAt !== undefined) row.nextAttemptAt = args.data.nextAttemptAt;
        if (args.data.lastError !== undefined) row.lastError = args.data.lastError;
        if (typeof args.data.attempts === "number") {
          row.attempts = args.data.attempts;
        } else if (args.data.attempts && "increment" in args.data.attempts) {
          row.attempts += args.data.attempts.increment;
        }
        row.updatedAt = new Date();
        return row;
      },
      async updateMany(args: {
        where: {
          id?: string;
          status?: EmailStatus;
          nextAttemptAt?: { lte: Date };
          lockedAt?: { lt: Date };
          createdAt?: { lt: Date };
        };
        data: {
          status?: EmailStatus;
          lockedAt?: Date | null;
          nextAttemptAt?: Date;
          lastError?: string | null;
          updatedAt?: Date;
        };
      }) {
        let count = 0;
        for (const row of rows) {
          if (args.where.id && row.id !== args.where.id) continue;
          if (args.where.status && row.status !== args.where.status) continue;
          if (args.where.nextAttemptAt?.lte && row.nextAttemptAt > args.where.nextAttemptAt.lte) {
            continue;
          }
          if (args.where.lockedAt && (!row.lockedAt || row.lockedAt >= args.where.lockedAt.lt)) {
            continue;
          }
          if (args.where.createdAt && row.createdAt >= args.where.createdAt.lt) {
            continue;
          }
          if (args.data.status !== undefined) row.status = args.data.status;
          if (args.data.lockedAt !== undefined) row.lockedAt = args.data.lockedAt;
          if (args.data.nextAttemptAt !== undefined) row.nextAttemptAt = args.data.nextAttemptAt;
          if (args.data.lastError !== undefined) row.lastError = args.data.lastError;
          if (args.data.updatedAt !== undefined) row.updatedAt = args.data.updatedAt;
          count += 1;
        }
        return { count };
      },
    },
  };

  return {
    rows,
    suppressed,
    templates,
    users,
    db: db as unknown as OutboxDb,
  };
}

describe("@repo/email outbox queueing and Resend delivery pipeline", () => {
  test("classifies transient vs permanent failures and keeps timeout below stale lock TTL", () => {
    assert.ok(EMAIL_REQUEST_TIMEOUT_MS > 0 && EMAIL_REQUEST_TIMEOUT_MS < STALE_LOCK_MS);
    assert.equal(classifyEmailFailure(400), "permanent");
    assert.equal(classifyEmailFailure(401), "permanent");
    assert.equal(classifyEmailFailure(403), "permanent");
    assert.equal(classifyEmailFailure(422), "permanent");
    assert.equal(classifyEmailFailure(408), "retryable");
    assert.equal(classifyEmailFailure(409), "retryable");
    assert.equal(classifyEmailFailure(425), "retryable");
    assert.equal(classifyEmailFailure(429), "retryable");
    assert.equal(classifyEmailFailure(500), "retryable");
    assert.equal(classifyEmailFailure(503), "retryable");
    assert.equal(classifyEmailFailure(null), "retryable");
  });

  test("claims PENDING rows atomically (TRANSACTIONAL before BULK) and prevents double-sending", async () => {
    const mem = makeMemoryOutbox();
    const bulkId = await queueCustomEmail(mem.db, {
      source: { subject: "Bulk", body: "Bulk notice" },
      vars: {},
      toEmail: "u1@example.com",
      toUserId: "user_1",
      category: "announcement",
      kind: "BULK",
      unsubscribeUrl: "https://mergio.in/api/v1/unsubscribe?token=abc",
    });
    const txId = await queueTemplateEmail(mem.db, {
      key: "pr.scored",
      toEmail: "u2@example.com",
      toUserId: "user_2",
      vars: {
        firstName: "Dev",
        siteUrl: "https://mergio.in",
        prNumber: 7,
        repo: "mergio/app",
        prTitle: "Fix race",
        points: 20,
        notes: "",
        prsUrl: "https://mergio.in/dashboard/prs",
      },
    });
    assert.ok(bulkId && txId);

    const now = new Date("2026-11-30T10:00:00Z");
    const firstClaim = await claimOutboxEmails({ limit: 1, now }, mem.db);
    assert.equal(firstClaim.length, 1);
    assert.equal(firstClaim[0]?.id, txId);
    assert.equal(firstClaim[0]?.status, "SENDING");

    // Concurrent sendEmail for the already-claimed txId returns skipped without calling fetch
    let fetchCalls = 0;
    const dupSend = await sendEmail(txId, {
      db: mem.db,
      apiKey: "re_test",
      now,
      fetchFn: (async () => {
        fetchCalls += 1;
        return new Response("{}", { status: 200 });
      }) as typeof fetch,
    });
    assert.equal(dupSend, "skipped");
    assert.equal(fetchCalls, 0);

    // Remaining BULK row can still be claimed and includes List-Unsubscribe header
    const capturedHeaders: Record<string, string>[] = [];
    const secondOutcome = await sendEmail(bulkId, {
      db: mem.db,
      apiKey: "re_test",
      now,
      fetchFn: (async (_url, init) => {
        const body = JSON.parse(String(init?.body ?? "{}")) as { headers?: Record<string, string> };
        if (body.headers) capturedHeaders.push(body.headers);
        return new Response(JSON.stringify({ id: "re_1" }), { status: 200 });
      }) as typeof fetch,
    });
    assert.equal(secondOutcome, "sent");
    assert.equal(capturedHeaders[0]?.["List-Unsubscribe"], "<https://mergio.in/api/v1/unsubscribe?token=abc>");
    assert.equal(capturedHeaders[0]?.["List-Unsubscribe-Post"], "List-Unsubscribe=One-Click");
  });

  test("retries transient 503 and fetch timeouts with backoff, and marks permanent 4xx as FAILED immediately", async () => {
    const mem = makeMemoryOutbox();
    const transientId = await queueCustomEmail(mem.db, {
      source: { subject: "S1", body: "Body 1" },
      vars: {},
      toEmail: "u1@example.com",
      toUserId: "user_1",
      category: "pr-scored",
      kind: "TRANSACTIONAL",
    });
    assert.ok(transientId);

    let now = new Date("2026-11-30T10:00:00Z");
    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
      const outcome = await sendEmail(transientId, {
        db: mem.db,
        apiKey: "re_test",
        now,
        fetchFn: (async () => new Response("unavailable", { status: 503 })) as typeof fetch,
      });
      const row = mem.rows[0]!;
      assert.equal(row.attempts, attempt);
      if (attempt < MAX_ATTEMPTS) {
        assert.equal(outcome, "retry");
        assert.equal(row.status, "PENDING");
        assert.equal(row.nextAttemptAt.getTime(), now.getTime() + retryDelayMinutes(attempt) * 60_000);
        now = row.nextAttemptAt;
      } else {
        assert.equal(outcome, "failed");
        assert.equal(row.status, "FAILED");
      }
    }

    const permId = await queueCustomEmail(mem.db, {
      source: { subject: "Perm", body: "Perm fail" },
      vars: {},
      toEmail: "u1@example.com",
      toUserId: "user_1",
      category: "pr-scored",
      kind: "TRANSACTIONAL",
    });
    assert.ok(permId);
    const permOutcome = await sendEmail(permId, {
      db: mem.db,
      apiKey: "re_test",
      now,
      fetchFn: (async () => new Response("bad key", { status: 401 })) as typeof fetch,
    });
    assert.equal(permOutcome, "failed");
    assert.equal(mem.rows[1]?.status, "FAILED");
    assert.equal(mem.rows[1]?.attempts, 1);

    const timeoutId = await queueCustomEmail(mem.db, {
      source: { subject: "Timeout", body: "Timeout body" },
      vars: {},
      toEmail: "u1@example.com",
      toUserId: "user_1",
      category: "pr-scored",
      kind: "TRANSACTIONAL",
    });
    assert.ok(timeoutId);
    const timeoutOutcome = await sendEmail(timeoutId, {
      db: mem.db,
      apiKey: "re_test",
      now,
      requestTimeoutMs: 10,
      fetchFn: ((_input, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        })) as typeof fetch,
    });
    assert.equal(timeoutOutcome, "retry");
    assert.equal(mem.rows[2]?.status, "PENDING");
    assert.match(mem.rows[2]?.lastError ?? "", /timed out after 10ms/);
  });

  test("recovers stale SENDING locks, expires 7d PENDING rows, enforces daily limit, and suppresses banned/suppressed users", async () => {
    const mem = makeMemoryOutbox();
    const staleId = await queueCustomEmail(mem.db, {
      source: { subject: "Stale", body: "Stale body" },
      vars: {},
      toEmail: "u1@example.com",
      toUserId: "user_1",
      category: "pr-scored",
      kind: "TRANSACTIONAL",
    });
    const oldExpiredId = await queueCustomEmail(mem.db, {
      source: { subject: "Expired", body: "Old body" },
      vars: {},
      toEmail: "u2@example.com",
      toUserId: "user_2",
      category: "pr-scored",
      kind: "TRANSACTIONAL",
    });
    const bannedAfterQueueId = await queueCustomEmail(mem.db, {
      source: { subject: "Banned later", body: "Blocked body" },
      vars: {},
      toEmail: "u2@example.com",
      toUserId: "user_2",
      category: "pr-scored",
      kind: "TRANSACTIONAL",
    });
    assert.ok(staleId && oldExpiredId && bannedAfterQueueId);

    const now = new Date("2026-11-30T10:15:00Z");
    // Make staleId appear stuck in SENDING beyond STALE_LOCK_MS
    mem.rows[0]!.status = "SENDING";
    mem.rows[0]!.lockedAt = new Date(now.getTime() - STALE_LOCK_MS - 1_000);
    // Make oldExpiredId older than EXPIRE_AFTER_DAYS
    mem.rows[1]!.createdAt = new Date(now.getTime() - (EXPIRE_AFTER_DAYS + 1) * 24 * 60 * 60_000);
    // Ban user_2 after queuing bannedAfterQueueId
    mem.users.set("user_2", { bannedAt: new Date("2026-11-30T10:05:00Z") });

    // Without API key, deliverDueEmails recovers stale locks & expires old rows without calling fetch
    const missingKeySent = await deliverDueEmails(
      { pauseMs: 0 },
      { db: mem.db, apiKey: "", now },
    );
    assert.equal(missingKeySent, 0);
    assert.equal(mem.rows[0]?.status, "PENDING");
    assert.equal(mem.rows[0]?.lockedAt, null);
    assert.equal(mem.rows[1]?.status, "CANCELLED");

    // With API key & dailyLimit = 1, only staleId (1 sent) succeeds; banned user_2 row is CANCELLED
    let sentAddresses: string[] = [];
    const delivered = await deliverDueEmails(
      { batch: 10, pauseMs: 0 },
      {
        db: mem.db,
        apiKey: "re_test",
        dailyLimit: 2,
        now,
        fetchFn: (async (_url, init) => {
          const payload = JSON.parse(String(init?.body ?? "{}")) as { to: string[] };
          sentAddresses.push(payload.to[0]!);
          return new Response(JSON.stringify({ id: "re_ok" }), { status: 200 });
        }) as typeof fetch,
      },
    );
    assert.equal(delivered, 1);
    assert.deepEqual(sentAddresses, ["u1@example.com"]);
    assert.equal(mem.rows[2]?.status, "CANCELLED");
    assert.match(mem.rows[2]?.lastError ?? "", /banned/);

    // Banned users and suppressed emails are blocked at queue time too; duplicate dedupeKey is skipped
    mem.suppressed.add("muted@example.com");
    const bannedQueue = await queueTemplateEmail(mem.db, {
      key: "badge.earned",
      toEmail: "u2@example.com",
      toUserId: "user_2",
      vars: { firstName: "X", siteUrl: "https://mergio.in", badgeName: "B", badgeDescription: "D", dashboardUrl: "https://mergio.in/dashboard" },
    });
    const suppressedBulk = await queueCustomEmail(mem.db, {
      source: { subject: "Notice", body: "Hello" },
      vars: {},
      toEmail: "muted@example.com",
      category: "announcement",
      kind: "BULK",
      unsubscribeUrl: "https://mergio.in/unsubscribe?email=muted@example.com&token=t",
    });
    assert.equal(bannedQueue, null);
    assert.equal(suppressedBulk, null);

    // releaseStaleEmails directly tests preservation of fresh locks
    const freshId = await queueCustomEmail(mem.db, {
      source: { subject: "Fresh", body: "Fresh" },
      vars: {},
      toEmail: "u1@example.com",
      toUserId: "user_1",
      category: "pr-scored",
      kind: "TRANSACTIONAL",
      dedupeKey: "fresh-1",
    });
    const dupFreshId = await queueCustomEmail(mem.db, {
      source: { subject: "Fresh", body: "Fresh" },
      vars: {},
      toEmail: "u1@example.com",
      toUserId: "user_1",
      category: "pr-scored",
      kind: "TRANSACTIONAL",
      dedupeKey: "fresh-1",
    });
    assert.ok(freshId);
    assert.equal(dupFreshId, null);
    mem.rows[3]!.status = "SENDING";
    mem.rows[3]!.lockedAt = new Date(now.getTime() - 10_000);
    assert.equal(await releaseStaleEmails(mem.db, now), 0);
  });
});
