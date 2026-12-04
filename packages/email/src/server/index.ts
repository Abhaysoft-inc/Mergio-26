import { Prisma, prisma, type EmailOutbox } from "@repo/db";
import { renderTemplate, type RenderOptions, type TemplateSource, type TemplateVars } from "../render";
import { getTemplateDefinition } from "../templates";
import { retryDelayMinutes } from "../unsubscribe";

// Unified email outbox & Resend delivery pipeline (PR #111 + F-13 safeguards).
// Emails are queued inside the caller's Postgres transaction (using skipDuplicates when a
// dedupeKey is provided so duplicate retries never trigger 25P02 aborts), claimed atomically
// via FOR UPDATE SKIP LOCKED / conditional SENDING transitions, checked for banned/suppressed
// recipients before dispatch, and delivered through Resend with Idempotency-Key and timeouts.

export const MAX_ATTEMPTS = 5;
/** Unsent emails older than this are cancelled instead of sent late. */
export const EXPIRE_AFTER_DAYS = 7;
/** How long one sender holds a SENDING lock before the backend recovers it as stale. */
export const STALE_LOCK_MS = 5 * 60_000;
/** Timeout applied to outbound Resend API calls so hung requests cannot wedge a worker. */
export const EMAIL_REQUEST_TIMEOUT_MS = 15_000;

export type FailureKind = "retryable" | "permanent";
export type SendResult = "sent" | "retry" | "failed" | "skipped";

export type OutboxDb = Pick<typeof prisma, "emailOutbox"> &
  Partial<Pick<typeof prisma, "$queryRaw" | "user" | "emailTemplate" | "emailSuppression">>;

/** Classifies Resend HTTP errors into retryable vs permanent failures. */
export function classifyEmailFailure(statusCode: number | null): FailureKind {
  if (statusCode === null) return "retryable";
  if (
    statusCode === 408 ||
    statusCode === 409 ||
    statusCode === 425 ||
    statusCode === 429 ||
    statusCode >= 500
  ) {
    return "retryable";
  }
  if (statusCode >= 400 && statusCode < 500) {
    return "permanent";
  }
  return "retryable";
}

function isUniqueConstraintError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
    return true;
  }
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/** The template as organizers last saved it, or the default definition. */
export async function loadTemplate(db: OutboxDb, key: string) {
  const definition = getTemplateDefinition(key);
  if (!definition) throw new Error(`Unknown email template "${key}"`);
  const custom =
    typeof db.emailTemplate?.findUnique === "function"
      ? await db.emailTemplate.findUnique({ where: { key } })
      : null;
  return {
    definition,
    subject: custom?.subject ?? definition.subject,
    body: custom?.body ?? definition.body,
    enabled: custom?.enabled ?? true,
    customized: Boolean(custom),
  };
}

/**
 * Renders a template into `{ key, category, kind, subject, text, html }`, returning `null`
 * if an organizer switched that template off.
 */
export async function renderTemplateEmail(
  db: OutboxDb,
  key: string,
  vars: TemplateVars,
  options: RenderOptions = {},
) {
  const template = await loadTemplate(db, key);
  if (!template.enabled) return null;
  const rendered = renderTemplate(template, vars, options);
  return {
    key: template.definition.key,
    category: template.definition.category,
    kind: template.definition.kind,
    ...rendered,
  };
}

export type QueueTemplateInput = {
  key: string;
  toEmail: string;
  toUserId?: string | null;
  vars: TemplateVars;
  /** Required for BULK templates: the signed unsubscribe link for this address. */
  unsubscribeUrl?: string | null;
  footerNote?: string | null;
  announcementId?: string | null;
  invitationId?: string | null;
  /** Optional per-user idempotency key (`(toUserId, dedupeKey)`). */
  dedupeKey?: string | null;
};

async function isUserBlockedForQueue(db: OutboxDb, toUserId: string | null | undefined): Promise<boolean> {
  if (!toUserId) return false;
  if (typeof db.user?.findUnique !== "function") return false;
  try {
    const user = await db.user.findUnique({
      where: { id: toUserId },
      select: { bannedAt: true },
    });
    return !user || user.bannedAt !== null;
  } catch (error) {
    console.error(`Email queue eligibility check failed for user ${toUserId}`, error);
    return true;
  }
}

async function insertOutboxRow(
  db: OutboxDb,
  data: {
    toEmail: string;
    toUserId: string | null;
    category: string;
    templateKey: string | null;
    kind: "TRANSACTIONAL" | "BULK";
    unsubscribeUrl: string | null;
    announcementId: string | null;
    invitationId: string | null;
    dedupeKey: string | null;
    subject: string;
    text: string;
    html: string;
  },
): Promise<string | null> {
  try {
    // Use skipDuplicates (ON CONFLICT DO NOTHING) when dedupeKey is provided so repeated
    // transactional events never raise P2002 and abort an active caller Postgres tx (25P02).
    const repo = db.emailOutbox as typeof db.emailOutbox & {
      createManyAndReturn?: (args: {
        data: (typeof data)[];
        skipDuplicates?: boolean;
        select: { id: true };
      }) => Promise<Array<{ id: string }>>;
    };
    if (data.dedupeKey && typeof repo.createManyAndReturn === "function") {
      const inserted = await repo.createManyAndReturn({
        data: [data],
        skipDuplicates: true,
        select: { id: true },
      });
      return inserted[0]?.id ?? null;
    }

    const sqlClient = db as {
      $queryRaw?: unknown;
      $executeRaw?: unknown;
      $transaction?: unknown;
    };
    const isSqlClient =
      typeof sqlClient.$queryRaw === "function" ||
      typeof sqlClient.$executeRaw === "function" ||
      typeof sqlClient.$transaction === "function";
    if (data.dedupeKey && isSqlClient) {
      throw new Error(
        "EmailOutbox client must implement createManyAndReturn for deduplicated PostgreSQL inserts.",
      );
    }

    const row = await db.emailOutbox.create({
      data,
      select: { id: true },
    });
    return row.id;
  } catch (error) {
    if (data.dedupeKey && isUniqueConstraintError(error)) {
      return null;
    }
    throw error;
  }
}

/**
 * Renders a template and writes it to the outbox. Returns the outbox id, or null when the template
 * is switched off, the recipient user is banned, (for BULK email) the address unsubscribed, or
 * `dedupeKey` collided.
 */
export async function queueTemplateEmail(db: OutboxDb, input: QueueTemplateInput) {
  const template = await loadTemplate(db, input.key);
  if (!template.enabled) return null;
  if (await isUserBlockedForQueue(db, input.toUserId)) return null;
  const toEmail = input.toEmail.trim().toLowerCase();
  const bulk = template.definition.kind === "BULK";
  if (bulk && (await isSuppressed(db, toEmail))) return null;

  const options: RenderOptions = {
    unsubscribeUrl: bulk ? input.unsubscribeUrl : null,
    footerNote: input.footerNote,
  };
  const rendered = renderTemplate(template, input.vars, options);
  return insertOutboxRow(db, {
    toEmail,
    toUserId: input.toUserId ?? null,
    category: template.definition.category,
    templateKey: template.definition.key,
    kind: template.definition.kind,
    unsubscribeUrl: options.unsubscribeUrl ?? null,
    announcementId: input.announcementId ?? null,
    invitationId: input.invitationId ?? null,
    dedupeKey: input.dedupeKey ?? null,
    ...rendered,
  });
}

/**
 * Queues an email written on the spot rather than from a stored template: announcements,
 * digests, and test sends of a template being edited. Same markup and layout as templates.
 */
export async function queueCustomEmail(
  db: OutboxDb,
  input: {
    source: TemplateSource;
    vars: TemplateVars;
    toEmail: string;
    toUserId?: string | null;
    category: string;
    kind: "TRANSACTIONAL" | "BULK";
    templateKey?: string | null;
    unsubscribeUrl?: string | null;
    footerNote?: string | null;
    announcementId?: string | null;
    dedupeKey?: string | null;
  },
) {
  if (await isUserBlockedForQueue(db, input.toUserId)) return null;
  const toEmail = input.toEmail.trim().toLowerCase();
  const bulk = input.kind === "BULK";
  if (bulk && (await isSuppressed(db, toEmail))) return null;
  const unsubscribe = bulk ? (input.unsubscribeUrl ?? null) : null;
  const rendered = renderTemplate(input.source, input.vars, {
    unsubscribeUrl: unsubscribe,
    footerNote: input.footerNote,
  });
  return insertOutboxRow(db, {
    toEmail,
    toUserId: input.toUserId ?? null,
    category: input.category,
    templateKey: input.templateKey ?? null,
    kind: input.kind,
    unsubscribeUrl: unsubscribe,
    announcementId: input.announcementId ?? null,
    invitationId: null,
    dedupeKey: input.dedupeKey ?? null,
    ...rendered,
  });
}

export async function isSuppressed(db: OutboxDb, email: string) {
  if (typeof db.emailSuppression?.findUnique !== "function") return false;
  const row = await db.emailSuppression.findUnique({ where: { email: email.trim().toLowerCase() } });
  return Boolean(row);
}

// ---------------------------------------------------------------------------
// Delivery (single pipeline shared by Next.js after() and backend worker)
// ---------------------------------------------------------------------------

export type EmailDeliveryDeps = {
  db?: OutboxDb;
  fetchFn?: typeof fetch;
  now?: Date;
  apiKey?: string | null;
  from?: string | null;
  dailyLimit?: number;
  requestTimeoutMs?: number;
};

const envConfig = () => ({
  apiKey: process.env.RESEND_API_KEY?.trim() || "",
  from: process.env.EMAIL_FROM?.trim() || "Mergio <noreply@mergio.in>",
  dailyLimit: Math.max(1, Number(process.env.EMAIL_DAILY_LIMIT) || 100),
});

export const emailConfigured = () => Boolean(envConfig().apiKey);

/** Emails sent in the last 24 hours, against Resend's daily allowance. */
export async function sentInLastDay(db: Pick<typeof prisma, "emailOutbox"> = prisma, now = new Date()) {
  return db.emailOutbox.count({
    where: { status: "SENT", sentAt: { gte: new Date(now.getTime() - 24 * 60 * 60 * 1000) } },
  });
}

/**
 * Atomically claims due PENDING rows by transitioning them to SENDING with `lockedAt = now`
 * using Postgres `FOR UPDATE SKIP LOCKED`, prioritizing TRANSACTIONAL ahead of BULK.
 */
export async function claimOutboxEmails(
  options: { ids?: string[]; limit?: number; now?: Date } = {},
  db: OutboxDb = prisma,
): Promise<EmailOutbox[]> {
  if (options.ids && options.ids.length === 0) return [];
  const limit = Math.min(100, Math.max(1, options.limit ?? 20));
  const now = options.now ?? new Date();

  if (typeof db.$queryRaw === "function") {
    const idFilter = options.ids ? Prisma.sql`AND "id" IN (${Prisma.join(options.ids)})` : Prisma.empty;
    return db.$queryRaw<EmailOutbox[]>`
      UPDATE "EmailOutbox"
      SET "status" = 'SENDING'::"EmailStatus",
          "lockedAt" = ${now},
          "updatedAt" = ${now}
      WHERE "id" IN (
        SELECT "id" FROM "EmailOutbox"
        WHERE "status" = 'PENDING'::"EmailStatus"
          AND "nextAttemptAt" <= ${now}
          ${idFilter}
        ORDER BY "kind" ASC, "createdAt" ASC
        FOR UPDATE SKIP LOCKED
        LIMIT ${limit}
      )
      RETURNING *
    `;
  }

  // Fallback for mocked unit tests lacking $queryRaw.
  const where: Prisma.EmailOutboxWhereInput = {
    status: "PENDING",
    nextAttemptAt: { lte: now },
    ...(options.ids ? { id: { in: options.ids } } : {}),
  };
  const candidates = await db.emailOutbox.findMany({
    where,
    orderBy: [{ kind: "asc" }, { createdAt: "asc" }],
    take: limit,
  });
  const claimed: EmailOutbox[] = [];
  for (const row of candidates) {
    const res = await db.emailOutbox.updateMany({
      where: { id: row.id, status: "PENDING", nextAttemptAt: { lte: now } },
      data: { status: "SENDING", lockedAt: now, updatedAt: now },
    });
    if (res.count === 1) {
      claimed.push({ ...row, status: "SENDING", lockedAt: now, updatedAt: now });
    }
  }
  return claimed;
}

/**
 * Resets expired SENDING locks (worker crashed mid-flight) back to PENDING so they can retry.
 */
export async function releaseStaleEmails(
  db: Pick<typeof prisma, "emailOutbox"> = prisma,
  now = new Date(),
  staleAfterMs = STALE_LOCK_MS,
): Promise<number> {
  const cutoff = new Date(now.getTime() - staleAfterMs);
  const { count } = await db.emailOutbox.updateMany({
    where: {
      status: "SENDING",
      lockedAt: { lt: cutoff },
    },
    data: {
      status: "PENDING",
      lockedAt: null,
      nextAttemptAt: now,
      lastError: "Delivery lock expired; retrying",
    },
  });
  return count;
}

async function checkOutboxRecipientEligible(
  db: OutboxDb,
  row: Pick<EmailOutbox, "id" | "toUserId" | "toEmail" | "kind">,
): Promise<{ status: "eligible" } | { status: "suppress"; reason: string } | { status: "error"; reason: string }> {
  if (row.kind === "BULK" && (await isSuppressed(db, row.toEmail))) {
    return { status: "suppress", reason: "Suppressed: recipient unsubscribed or bounced" };
  }
  if (typeof db.user?.findUnique !== "function") {
    return row.toUserId
      ? { status: "error", reason: "Recipient eligibility lookup unavailable; postponing delivery" }
      : { status: "eligible" };
  }
  try {
    if (row.toUserId) {
      const user = await db.user.findUnique({
        where: { id: row.toUserId },
        select: { bannedAt: true },
      });
      if (!user) {
        return { status: "suppress", reason: "Suppressed: recipient user does not exist" };
      }
      if (user.bannedAt !== null) {
        return { status: "suppress", reason: "Suppressed: recipient user is banned" };
      }
      return { status: "eligible" };
    }
    const userByEmail = await db.user.findUnique({
      where: { email: row.toEmail.trim().toLowerCase() },
      select: { bannedAt: true },
    });
    if (userByEmail && userByEmail.bannedAt !== null) {
      return { status: "suppress", reason: "Suppressed: recipient user is banned" };
    }
    return { status: "eligible" };
  } catch (error) {
    console.error(`Outbox recipient eligibility check failed for ${row.id}`, error);
    return { status: "error", reason: "Recipient eligibility check failed; postponing delivery" };
  }
}

function listUnsubscribeTarget(unsubscribeUrl: string): string {
  // PR #111 links hit `/unsubscribe?email=...` in browser and `/api/v1/email/unsubscribe?email=...`
  // for RFC 8058 mail apps; F-13 category links already point to `/api/v1/unsubscribe?token=...`.
  if (unsubscribeUrl.includes("/unsubscribe?email=")) {
    return unsubscribeUrl.replace("/unsubscribe?", "/api/v1/email/unsubscribe?");
  }
  return unsubscribeUrl;
}

async function deliverClaimedRow(
  row: EmailOutbox,
  deps: Required<Pick<EmailDeliveryDeps, "db" | "fetchFn" | "now" | "requestTimeoutMs">> & {
    apiKey: string;
    from: string;
  },
): Promise<SendResult> {
  const { db, fetchFn, now, apiKey, from, requestTimeoutMs } = deps;

  const eligibility = await checkOutboxRecipientEligible(db, row);
  if (eligibility.status === "suppress") {
    await db.emailOutbox.update({
      where: { id: row.id },
      data: { status: "CANCELLED", lockedAt: null, lastError: eligibility.reason },
    });
    return "failed";
  }
  if (eligibility.status === "error") {
    await db.emailOutbox.update({
      where: { id: row.id },
      data: {
        status: "PENDING",
        lockedAt: null,
        nextAttemptAt: new Date(now.getTime() + retryDelayMinutes(row.attempts + 1) * 60_000),
        lastError: eligibility.reason,
      },
    });
    return "skipped";
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, requestTimeoutMs);

  try {
    const response = await fetchFn("https://api.resend.com/emails", {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        // Resend never delivers the same outbox row twice, even if a retry overlaps.
        "Idempotency-Key": row.id,
      },
      body: JSON.stringify({
        from,
        to: [row.toEmail],
        subject: row.subject,
        text: row.text,
        html: row.html,
        ...(row.unsubscribeUrl
          ? {
              headers: {
                "List-Unsubscribe": `<${listUnsubscribeTarget(row.unsubscribeUrl)}>`,
                "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
              },
            }
          : {}),
      }),
    });
    if (response.ok) {
      await db.emailOutbox.update({
        where: { id: row.id },
        data: {
          status: "SENT",
          sentAt: now,
          lockedAt: null,
          attempts: { increment: 1 },
          lastError: null,
        },
      });
      return "sent";
    }
    const detail = `Resend answered ${response.status}: ${(await response.text()).slice(0, 300)}`;
    const failureKind = classifyEmailFailure(response.status);
    return recordFailure(db, row.id, row.attempts, detail, failureKind === "permanent", now);
  } catch (error) {
    const message = timedOut
      ? `Resend request timed out after ${requestTimeoutMs}ms`
      : error instanceof Error
        ? error.message
        : String(error);
    return recordFailure(db, row.id, row.attempts, message, false, now);
  } finally {
    clearTimeout(timer);
  }
}

async function recordFailure(
  db: OutboxDb,
  id: string,
  attempts: number,
  message: string,
  permanent: boolean,
  now: Date,
): Promise<"failed" | "retry"> {
  const tries = attempts + 1;
  const giveUp = permanent || tries >= MAX_ATTEMPTS;
  console.error(`[email] outbox ${id} failed (try ${tries}): ${message}`);
  await db.emailOutbox.update({
    where: { id },
    data: {
      attempts: tries,
      lockedAt: null,
      lastError: message,
      status: giveUp ? "FAILED" : "PENDING",
      nextAttemptAt: new Date(now.getTime() + retryDelayMinutes(tries) * 60_000),
    },
  });
  return giveUp ? "failed" : "retry";
}

/** Sends one PENDING email if it is due and not taken by another caller. Never throws. */
export async function sendEmail(id: string, deps: EmailDeliveryDeps = {}): Promise<SendResult> {
  const env = envConfig();
  const apiKey = deps.apiKey !== undefined ? (deps.apiKey ?? "") : env.apiKey;
  const from = deps.from !== undefined ? (deps.from ?? env.from) : env.from;
  if (!apiKey) return "skipped";

  const db = deps.db ?? prisma;
  const now = deps.now ?? new Date();
  const claimed = await claimOutboxEmails({ ids: [id], limit: 1, now }, db);
  const row = claimed[0];
  if (!row) return "skipped";

  return deliverClaimedRow(row, {
    db,
    fetchFn: deps.fetchFn ?? fetch,
    now,
    apiKey,
    from,
    requestTimeoutMs: Math.max(1, deps.requestTimeoutMs ?? EMAIL_REQUEST_TIMEOUT_MS),
  });
}

/** Sends these emails now (the web app, right after the change that queued them). */
export async function sendEmails(ids: (string | null | undefined)[], deps: EmailDeliveryDeps = {}) {
  for (const id of ids) if (id) await sendEmail(id, deps);
}

/**
 * One pass of the backend's email loop: expires stale queued emails older than 7 days,
 * recovers expired SENDING locks, claims due PENDING emails atomically via FOR UPDATE SKIP LOCKED
 * (TRANSACTIONAL first) within the daily allowance, and delivers them through Resend.
 */
export async function deliverDueEmails(
  { batch = 20, pauseMs = 600 }: { batch?: number; pauseMs?: number } = {},
  deps: EmailDeliveryDeps = {},
) {
  const db = deps.db ?? prisma;
  const now = deps.now ?? new Date();
  await db.emailOutbox.updateMany({
    where: {
      status: "PENDING",
      createdAt: { lt: new Date(now.getTime() - EXPIRE_AFTER_DAYS * 24 * 60 * 60 * 1000) },
    },
    data: { status: "CANCELLED", lastError: `Not sent within ${EXPIRE_AFTER_DAYS} days` },
  });
  await releaseStaleEmails(db, now);

  const env = envConfig();
  const apiKey = deps.apiKey !== undefined ? (deps.apiKey ?? "") : env.apiKey;
  const from = deps.from !== undefined ? (deps.from ?? env.from) : env.from;
  const dailyLimit = deps.dailyLimit ?? env.dailyLimit;
  if (!apiKey) return 0;

  const room = dailyLimit - (await sentInLastDay(db, now));
  if (room <= 0) return 0;

  const due = await claimOutboxEmails({ limit: Math.min(batch, room), now }, db);
  if (due.length === 0) return 0;

  const fetchFn = deps.fetchFn ?? fetch;
  const requestTimeoutMs = Math.max(1, deps.requestTimeoutMs ?? EMAIL_REQUEST_TIMEOUT_MS);
  let sent = 0;
  for (let i = 0; i < due.length; i += 1) {
    const outcome = await deliverClaimedRow(due[i]!, {
      db,
      fetchFn,
      now,
      apiKey,
      from,
      requestTimeoutMs,
    });
    if (outcome === "sent") sent += 1;
    // Resend allows a few requests a second; stay well under it.
    if (pauseMs > 0 && i < due.length - 1) {
      await new Promise((resolve) => setTimeout(resolve, pauseMs));
    }
  }
  return sent;
}
