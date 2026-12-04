import { Prisma, prisma, type Notification, type NotificationPreference } from "./index";
import { escapeHtml, queueEmail } from "./email";
import {
  NOTIFICATION_CATEGORIES,
  isNotificationCategory,
  notificationCategoryInfo,
  type NotificationCategory,
  type NotificationCategoryMeta,
} from "./notification-categories";
import {
  buildUnsubscribeUrl,
  resolveAppBaseUrl,
  resolveUnsubscribeBaseUrl,
  resolveUnsubscribeSecret,
} from "./unsubscribe";

export type NotificationDbClient = Pick<
  typeof prisma,
  "notification" | "notificationPreference" | "user"
>;
export type NotificationAndEmailDbClient = NotificationDbClient &
  Pick<typeof prisma, "emailOutbox">;

export type ResolvedNotificationPreference = NotificationCategoryMeta & {
  inAppEnabled: boolean;
  emailEnabled: boolean;
};

export type NotificationPreferencePatch = {
  category: NotificationCategory;
  inAppEnabled?: boolean;
  emailEnabled?: boolean;
};

export type NotifyUserInput = {
  userId: string;
  category: NotificationCategory;
  title: string;
  body: string;
  href?: string | null;
  dedupeKey?: string | null;
  recipientBanned?: boolean;
};

export type NotifyUserResult = {
  created: boolean;
  muted: boolean;
  notification: Notification | null;
};

export type DisputeUpdateStatus = "IN_REVIEW" | "UPHELD" | "REJECTED";

export type DisputeUpdateNotificationInput = {
  userId: string;
  disputeId: string;
  pullRequestId: string;
  prNumber: number;
  repoFullName: string;
  status: DisputeUpdateStatus;
  note?: string | null;
  recipient?: { email: string; name?: string | null; bannedAt?: Date | null };
  recipientBanned?: boolean;
};

export type NotifyAndQueueEmailInput = NotifyUserInput & {
  email?: {
    toEmail: string;
    subject: string;
    text: string;
    html: string;
    templateKey?: string | null;
    kind?: "TRANSACTIONAL" | "BULK";
    announcementId?: string | null;
  } | null;
};

export type NotifyAndQueueEmailResult = {
  inApp: NotifyUserResult;
  emailId: string | null;
  emailMuted: boolean;
};

/** Merges stored overrides with defaults so every canonical category has explicit channel booleans. */
export function mergeNotificationPreferences(
  rows: Pick<NotificationPreference, "category" | "inAppEnabled" | "emailEnabled">[],
): ResolvedNotificationPreference[] {
  const byCategory = new Map(rows.map((row) => [row.category, row]));
  return NOTIFICATION_CATEGORIES.map((meta) => {
    const stored = byCategory.get(meta.key);
    return {
      ...meta,
      inAppEnabled: meta.supportsInApp ? (stored?.inAppEnabled ?? true) : false,
      emailEnabled: meta.supportsEmail ? (stored?.emailEnabled ?? true) : false,
    };
  });
}

/** Loads a user's notification preferences across all canonical categories. */
export async function getNotificationPreferences(
  userId: string,
  client: Pick<NotificationDbClient, "notificationPreference"> = prisma,
): Promise<ResolvedNotificationPreference[]> {
  const rows = await client.notificationPreference.findMany({
    where: { userId },
    select: { category: true, inAppEnabled: true, emailEnabled: true },
  });
  return mergeNotificationPreferences(rows);
}

/** Upserts per-category mute settings for a user and returns the resolved preference list. */
export async function updateNotificationPreferences(
  userId: string,
  patches: NotificationPreferencePatch[],
  client: Pick<NotificationDbClient, "notificationPreference"> = prisma,
): Promise<ResolvedNotificationPreference[]> {
  for (const patch of patches) {
    const meta = isNotificationCategory(patch.category)
      ? notificationCategoryInfo(patch.category)
      : null;
    if (!meta) {
      throw new Error(`Unknown notification category: ${patch.category}`);
    }
    const existing = await client.notificationPreference.findUnique({
      where: { userId_category: { userId, category: patch.category } },
      select: { inAppEnabled: true, emailEnabled: true },
    });
    // Unsupported channels can never be enabled regardless of caller input.
    const inAppEnabled = meta.supportsInApp
      ? (patch.inAppEnabled ?? existing?.inAppEnabled ?? true)
      : false;
    const emailEnabled = meta.supportsEmail
      ? (patch.emailEnabled ?? existing?.emailEnabled ?? true)
      : false;

    await client.notificationPreference.upsert({
      where: { userId_category: { userId, category: patch.category } },
      create: { userId, category: patch.category, inAppEnabled, emailEnabled },
      update: { inAppEnabled, emailEnabled },
    });
  }
  return getNotificationPreferences(userId, client);
}

/** Returns true unless the category does not support in-app alerts or the user muted it. */
export async function isInAppNotificationEnabled(
  userId: string,
  category: NotificationCategory,
  client: Pick<NotificationDbClient, "notificationPreference"> = prisma,
): Promise<boolean> {
  const meta = notificationCategoryInfo(category);
  if (!meta?.supportsInApp) return false;

  const pref = await client.notificationPreference.findUnique({
    where: { userId_category: { userId, category } },
    select: { inAppEnabled: true },
  });
  return pref?.inAppEnabled ?? true;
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

/**
 * Builds a transition-versioned dedupe key from the previous `reviewedAt` timestamp
 * (epoch ms, or `0` before the first review). Separating transitions by prior review
 * timestamp allows APPROVED -> REJECTED -> APPROVED re-reviews to emit new notifications
 * while suppressing retries for the same transition.
 */
export function registrationDecisionDedupeKey(
  registrationId: string,
  decision: "APPROVED" | "REJECTED",
  previousReviewedAt: Date | null | undefined,
): string {
  const version = previousReviewedAt ? previousReviewedAt.getTime() : 0;
  return `registration:${registrationId}:${decision}:r${version}`;
}

/**
 * Enforces safe internal relative paths (`/...`) so notification clicks cannot redirect
 * to external origins, protocol-relative URLs (`//...`), or header-injected strings.
 */
export function sanitizeNotificationHref(href: string | null | undefined): string | null {
  if (href == null) return null;
  const trimmed = href.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || /[\r\n\0]/.test(trimmed)) {
    throw new Error("Notification href must be a safe relative path starting with '/'.");
  }
  return trimmed;
}

/** Returns true when a user record exists and is not banned (`bannedAt == null`). */
export function isEligibleNotificationRecipient(
  user: { bannedAt?: Date | null } | null | undefined,
): boolean {
  return Boolean(user) && (user?.bannedAt ?? null) === null;
}

type NotificationTxCapableClient<TClient extends NotificationDbClient> = TClient & {
  $transaction?: <T>(fn: (tx: TClient) => Promise<T>) => Promise<T>;
};

type UserRowLockClient = {
  $queryRaw?: Pick<typeof prisma, "$queryRaw">["$queryRaw"];
};

async function runNotificationTx<TClient extends NotificationDbClient, TResult>(
  client: TClient,
  fn: (tx: TClient) => Promise<TResult>,
): Promise<TResult> {
  const txCapable = client as NotificationTxCapableClient<TClient>;
  if (typeof txCapable.$transaction === "function") {
    return txCapable.$transaction((tx) => fn(tx));
  }
  return fn(client);
}

/**
 * Checks whether the recipient is ineligible (`bannedAt != null` or missing user).
 * `recipientBanned: true` suppresses immediately; `recipientBanned: false` NEVER
 * bypasses a live database lookup. When running inside Prisma / a Prisma transaction,
 * acquires `FOR SHARE` on the `User` row before reading `bannedAt` so concurrent
 * bans cannot race with notification/outbox writes under READ COMMITTED.
 * Unavailable or failing lookups fail closed (treated as ineligible).
 */
async function isRecipientBanned(
  client: NotificationDbClient,
  input: Pick<NotifyUserInput, "userId" | "recipientBanned">,
): Promise<boolean> {
  if (input.recipientBanned === true) {
    return true;
  }
  const userLookup = (client as Partial<NotificationDbClient>).user;
  if (typeof userLookup?.findUnique !== "function") {
    return true;
  }
  try {
    const rawClient = client as NotificationDbClient & UserRowLockClient;
    if (typeof rawClient.$queryRaw === "function") {
      await rawClient.$queryRaw`SELECT 1 FROM "User" WHERE "id" = ${input.userId} FOR SHARE`;
    }
    const user = await userLookup.findUnique({
      where: { id: input.userId },
      select: { bannedAt: true },
    });
    return !isEligibleNotificationRecipient(user);
  } catch (error) {
    console.error(`Failed recipient eligibility check for ${input.userId}`, error);
    return true;
  }
}

async function notifyUserWithVerifiedEligibility(
  client: NotificationDbClient,
  input: NotifyUserInput,
  safeHref: string | null,
): Promise<NotifyUserResult> {
  const meta = notificationCategoryInfo(input.category);
  if (!meta?.supportsInApp) {
    return { created: false, muted: false, notification: null };
  }

  const enabled = await isInAppNotificationEnabled(input.userId, input.category, client);
  if (!enabled) {
    return { created: false, muted: true, notification: null };
  }

  const data = {
    userId: input.userId,
    category: input.category,
    title: input.title,
    body: input.body,
    href: safeHref,
    dedupeKey: input.dedupeKey ?? null,
  };

  try {
    // Use ON CONFLICT DO NOTHING (skipDuplicates) inside Postgres so duplicate dedupeKey
    // inserts never raise 23505/P2002 and abort an active caller $transaction (25P02).
    const notificationRepo = client.notification as typeof client.notification & {
      createManyAndReturn?: (args: {
        data: (typeof data)[];
        skipDuplicates?: boolean;
      }) => Promise<Notification[]>;
    };
    if (input.dedupeKey && typeof notificationRepo.createManyAndReturn === "function") {
      const inserted = await notificationRepo.createManyAndReturn({
        data: [data],
        skipDuplicates: true,
      });
      if (inserted.length === 0) {
        return { created: false, muted: false, notification: null };
      }
      return { created: true, muted: false, notification: inserted[0]! };
    }

    // Real SQL clients must support createManyAndReturn; falling back to create()
    // would throw on unique collisions and abort the caller's PostgreSQL transaction.
    const sqlClient = client as {
      $queryRaw?: unknown;
      $executeRaw?: unknown;
      $transaction?: unknown;
    };
    const isSqlClient =
      typeof sqlClient.$queryRaw === "function" ||
      typeof sqlClient.$executeRaw === "function" ||
      typeof sqlClient.$transaction === "function";
    if (input.dedupeKey && isSqlClient) {
      throw new Error(
        "Notification client must implement createManyAndReturn for deduplicated PostgreSQL inserts.",
      );
    }

    const notification = await client.notification.create({ data });
    return { created: true, muted: false, notification };
  } catch (error) {
    if (input.dedupeKey && isUniqueConstraintError(error)) {
      return { created: false, muted: false, notification: null };
    }
    throw error;
  }
}

/**
 * Creates an in-app notification for `userId` unless the recipient is banned/missing,
 * eligibility lookup fails, the category does not support in-app notifications, or
 * `userId` muted it.
 * When `(userId, dedupeKey)` already exists, returns `{ created: false, muted: false, notification: null }`.
 */
export async function notifyUser(
  client: NotificationDbClient,
  input: NotifyUserInput,
): Promise<NotifyUserResult> {
  const safeHref = sanitizeNotificationHref(input.href);
  if (input.recipientBanned === true) {
    return { created: false, muted: false, notification: null };
  }
  return runNotificationTx(client, async (tx) => {
    if (await isRecipientBanned(tx, input)) {
      return { created: false, muted: false, notification: null };
    }
    return notifyUserWithVerifiedEligibility(tx, input, safeHref);
  });
}

/** Returns true unless the category does not support email or the user unsubscribed/muted it. */
export async function isEmailNotificationEnabled(
  userId: string,
  category: NotificationCategory,
  client: Pick<NotificationDbClient, "notificationPreference"> = prisma,
): Promise<boolean> {
  const meta = notificationCategoryInfo(category);
  if (!meta?.supportsEmail) return false;

  const pref = await client.notificationPreference.findUnique({
    where: { userId_category: { userId, category } },
    select: { emailEnabled: true },
  });
  return pref?.emailEnabled ?? true;
}

/**
 * Appends a per-category unsubscribe footer when a signing secret is configured.
 * Never throws if no secret is set so local tests/environments without secrets keep working.
 */
function applyUnsubscribeFooter(options: {
  userId: string;
  category: NotificationCategory;
  text: string;
  html: string;
  baseUrl?: string;
  secret?: string;
}): { text: string; html: string; unsubscribeUrl: string | null } {
  const secret = resolveUnsubscribeSecret(options.secret);
  const baseUrl = resolveUnsubscribeBaseUrl(options.baseUrl);
  if (!secret || !baseUrl) {
    return { text: options.text, html: options.html, unsubscribeUrl: null };
  }
  const meta = notificationCategoryInfo(options.category);
  if (!meta?.supportsEmail) {
    return { text: options.text, html: options.html, unsubscribeUrl: null };
  }
  const url = buildUnsubscribeUrl(options.userId, options.category, {
    baseUrl,
    secret,
  });
  const label = meta.label;
  const text = `${options.text.trimEnd()}\n\n---\nUnsubscribe from ${label} emails: ${url}\n`;
  const html = `${options.html}<p style="margin:20px 0 0;padding-top:12px;border-top:1px solid #e2e8f0;font-size:12px;color:#64748b">Don't want ${escapeHtml(label)} emails? <a href="${escapeHtml(url)}" style="color:#475569">Unsubscribe from this category</a>.</p>`;
  return { text, html, unsubscribeUrl: url };
}

export function withUnsubscribeFooter(options: {
  userId: string;
  category: NotificationCategory;
  text: string;
  html: string;
  baseUrl?: string;
  secret?: string;
}): { text: string; html: string; unsubscribeUrl: string | null } {
  return applyUnsubscribeFooter(options);
}

/**
 * Atomically creates an in-app notification and queues a preference-checked email
 * inside the same database client/transaction, deduplicated per (userId, dedupeKey).
 * Banned recipients receive neither in-app notifications nor emails.
 */
export async function notifyAndQueueEmail(
  client: NotificationAndEmailDbClient,
  input: NotifyAndQueueEmailInput,
): Promise<NotifyAndQueueEmailResult> {
  const safeHref = sanitizeNotificationHref(input.href);
  if (input.recipientBanned === true) {
    return {
      inApp: { created: false, muted: false, notification: null },
      emailId: null,
      emailMuted: false,
    };
  }

  return runNotificationTx(client, async (tx) => {
    if (await isRecipientBanned(tx, input)) {
      return {
        inApp: { created: false, muted: false, notification: null },
        emailId: null,
        emailMuted: false,
      };
    }

    const inApp = await notifyUserWithVerifiedEligibility(tx, input, safeHref);
    if (!input.email) {
      return { inApp, emailId: null, emailMuted: false };
    }

    const emailEnabled = await isEmailNotificationEnabled(input.userId, input.category, tx);
    if (!emailEnabled) {
      return { inApp, emailId: null, emailMuted: true };
    }

    const content = applyUnsubscribeFooter({
      userId: input.userId,
      category: input.category,
      text: input.email.text,
      html: input.email.html,
    });

    const emailId = await queueEmail(tx, {
      toEmail: input.email.toEmail,
      toUserId: input.userId,
      category: input.category,
      subject: input.email.subject,
      text: content.text,
      html: content.html,
      dedupeKey: input.dedupeKey ?? null,
      templateKey: input.email.templateKey ?? null,
      kind: input.email.kind ?? "TRANSACTIONAL",
      unsubscribeUrl: content.unsubscribeUrl,
      announcementId: input.email.announcementId ?? null,
    });

    return { inApp, emailId, emailMuted: false };
  });
}

const DISPUTE_STATUS_COPY: Record<
  DisputeUpdateStatus,
  { title: string; summary: string }
> = {
  IN_REVIEW: {
    title: "Dispute in review",
    summary: "is now being reviewed by the organizers.",
  },
  UPHELD: {
    title: "Dispute upheld",
    summary: "was upheld. Any score adjustment has been applied to your ledger.",
  },
  REJECTED: {
    title: "Dispute rejected",
    summary: "was reviewed and not upheld.",
  },
};

function siteBaseUrl() {
  return resolveAppBaseUrl() ?? "https://mergio.in";
}

/**
 * Reusable helper for dispute status notifications & optional email (F-13 Milestones 1 & 2).
 * Dispute resolution itself will invoke this once implemented.
 */
export async function notifyDisputeUpdate(
  client: NotificationDbClient | NotificationAndEmailDbClient,
  input: DisputeUpdateNotificationInput,
): Promise<NotifyUserResult & { emailId?: string | null }> {
  const copy = DISPUTE_STATUS_COPY[input.status];
  const note = input.note?.trim();
  const baseBody = `Your dispute for ${input.repoFullName}#${input.prNumber} ${copy.summary}`;
  const body = note ? `${baseBody} Note: ${note}` : baseBody;
  const href = `/dashboard/prs?pr=${encodeURIComponent(input.pullRequestId)}`;
  const dedupeKey = `dispute:${input.disputeId}:${input.status}`;
  const title = `${copy.title}: ${input.repoFullName}#${input.prNumber}`;
  const recipientBanned =
    input.recipientBanned ??
    (input.recipient?.bannedAt !== undefined ? input.recipient.bannedAt !== null : undefined);

  if (input.recipient && "emailOutbox" in client) {
    const firstName = input.recipient.name?.trim().split(" ")[0] || "there";
    const prsUrl = `${siteBaseUrl()}${href}`;
    const result = await notifyAndQueueEmail(client, {
      userId: input.userId,
      category: "dispute-update",
      title,
      body,
      href,
      dedupeKey,
      recipientBanned,
      email: {
        toEmail: input.recipient.email,
        subject: title,
        text: `Hi ${firstName},\n\n${body}\n\nView your pull requests: ${prsUrl}\n\nThe Mergio team\n`,
        html: [
          `<div style="font-family:system-ui,-apple-system,'Segoe UI',sans-serif;font-size:15px;line-height:1.6;color:#0e1726;max-width:560px">`,
          `<p style="margin:0 0 14px">Hi ${escapeHtml(firstName)},</p>`,
          `<p style="margin:0 0 14px">${escapeHtml(body)}</p>`,
          `<p style="margin:0 0 20px"><a href="${prsUrl}" style="display:inline-block;padding:10px 16px;border-radius:8px;background:#0e1726;color:#fff;text-decoration:none;font-weight:600">View pull requests</a></p>`,
          `<p style="margin:0;color:#5d6a7c">The Mergio team</p>`,
          `</div>`,
        ].join(""),
        templateKey: "dispute.update",
      },
    });
    return { ...result.inApp, emailId: result.emailId };
  }

  return notifyUser(client, {
    userId: input.userId,
    category: "dispute-update",
    title,
    body,
    href,
    dedupeKey,
    recipientBanned,
  });
}
