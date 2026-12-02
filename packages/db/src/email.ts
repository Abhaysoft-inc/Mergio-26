import { Prisma, prisma } from "./index";

// Transactional EmailOutbox insertion helpers shared by @repo/db/notifications and
// @repo/db/announcements. All outbox delivery, retries, locking, and Resend calls live
// strictly in @repo/email/server so only one email delivery pipeline exists.

export type Email = {
  toEmail: string;
  toUserId?: string | null;
  category: string;
  subject: string;
  text: string;
  html: string;
  dedupeKey?: string | null;
  templateKey?: string | null;
  kind?: "TRANSACTIONAL" | "BULK";
  unsubscribeUrl?: string | null;
  announcementId?: string | null;
  invitationId?: string | null;
};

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
 * Writes an email to EmailOutbox inside a transaction and returns its id.
 * When `dedupeKey` collides on `(toUserId, dedupeKey)`, returns `null` without queuing twice
 * and without aborting an active PostgreSQL transaction (`25P02`).
 */
export async function queueEmail(
  tx: Pick<Prisma.TransactionClient, "emailOutbox">,
  email: Email,
): Promise<string | null> {
  const data = {
    toEmail: email.toEmail.trim().toLowerCase(),
    toUserId: email.toUserId ?? null,
    category: email.category,
    subject: email.subject,
    text: email.text,
    html: email.html,
    dedupeKey: email.dedupeKey ?? null,
    templateKey: email.templateKey ?? null,
    kind: email.kind ?? ("TRANSACTIONAL" as const),
    unsubscribeUrl: email.unsubscribeUrl ?? null,
    announcementId: email.announcementId ?? null,
    invitationId: email.invitationId ?? null,
  };

  try {
    // Use ON CONFLICT DO NOTHING (skipDuplicates) in Postgres so duplicate (toUserId, dedupeKey)
    // inserts never raise 23505/P2002 and abort the surrounding caller $transaction (25P02).
    const outboxRepo = tx.emailOutbox as typeof tx.emailOutbox & {
      createManyAndReturn?: (args: {
        data: (typeof data)[];
        skipDuplicates?: boolean;
        select: { id: true };
      }) => Promise<Array<{ id: string }>>;
    };
    if (email.dedupeKey && typeof outboxRepo.createManyAndReturn === "function") {
      const inserted = await outboxRepo.createManyAndReturn({
        data: [data],
        skipDuplicates: true,
        select: { id: true },
      });
      return inserted[0]?.id ?? null;
    }

    // Real SQL clients must support createManyAndReturn; falling back to create()
    // would raise P2002 on duplicate dedupeKey and abort the caller's Postgres transaction.
    const sqlClient = tx as {
      $queryRaw?: unknown;
      $executeRaw?: unknown;
      $transaction?: unknown;
    };
    const isSqlClient =
      typeof sqlClient.$queryRaw === "function" ||
      typeof sqlClient.$executeRaw === "function" ||
      typeof sqlClient.$transaction === "function";
    if (email.dedupeKey && isSqlClient) {
      throw new Error(
        "EmailOutbox client must implement createManyAndReturn for deduplicated PostgreSQL inserts.",
      );
    }

    const row = await tx.emailOutbox.create({
      data,
      select: { id: true },
    });
    return row.id;
  } catch (error) {
    if (email.dedupeKey && isUniqueConstraintError(error)) {
      return null;
    }
    throw error;
  }
}

/** Escapes text for use inside HTML email bodies. */
export function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}
