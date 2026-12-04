// Backend F-13 notification event formatters for PR scoring, PR invalidation, and
// newly unlocked badges. Renders organizer-editable templates via @repo/email/server
// and delegates to @repo/db/notifications so in-app alerts and EmailOutbox rows
// respect preferences, banned-user checks, unsubscribe headers, and dedupe keys.

import { prisma, type ScoreReason } from "@repo/db";
import {
  isEligibleNotificationRecipient,
  notifyAndQueueEmail,
  type NotificationAndEmailDbClient,
} from "@repo/db/notifications";
import { resolveAppBaseUrl } from "@repo/db/unsubscribe";
import { renderTemplateEmail, type OutboxDb } from "@repo/email/server";
import { reasonTitle } from "@repo/scoring";

function siteBaseUrl() {
  return resolveAppBaseUrl() ?? "https://mergio.in";
}

function firstNameOf(name: string | null | undefined) {
  return name?.trim().split(/\s+/)[0] || "there";
}

export type NotificationEventDbClient = NotificationAndEmailDbClient &
  Partial<Pick<typeof prisma, "emailTemplate">>;

export type RecipientUser = {
  id: string;
  email: string;
  name: string;
  bannedAt: Date | null;
};

export async function notifyPrScoredEvent(
  input: {
    user: RecipientUser;
    pullRequestId: string;
    prNumber: number;
    prTitle: string;
    repoFullName: string;
    points: number;
    notes?: string[];
    eventSequence?: number;
  },
  db: NotificationEventDbClient = prisma,
) {
  const baseUrl = siteBaseUrl();
  const href = `/dashboard/prs?pr=${encodeURIComponent(input.pullRequestId)}`;
  const ctaUrl = `${baseUrl}${href}`;
  const title = `PR #${input.prNumber} scored (+${input.points} pts)`;
  const noteText = input.notes && input.notes.length > 0 ? input.notes.join("; ") : "";
  const noteSuffix = noteText ? ` (${noteText})` : "";
  const body = `Your pull request ${input.repoFullName}#${input.prNumber} ("${input.prTitle}") earned ${input.points} points.${noteSuffix}`;
  // Event-sequence keys allow SCORED -> INVALIDATED -> SCORED cycles to emit a fresh
  // alert per transition while deduplicating duplicate job retries in the same state.
  const dedupeKey =
    input.eventSequence !== undefined
      ? `pr-scored:${input.pullRequestId}:ev${input.eventSequence}`
      : `pr-scored:${input.pullRequestId}`;
  const recipientEligible = isEligibleNotificationRecipient(input.user);
  const rendered = recipientEligible
    ? await renderTemplateEmail(db as OutboxDb, "pr.scored", {
        firstName: firstNameOf(input.user.name),
        siteUrl: baseUrl,
        prNumber: input.prNumber,
        repo: input.repoFullName,
        prTitle: input.prTitle,
        points: input.points,
        notes: noteText,
        prsUrl: ctaUrl,
      })
    : null;

  return notifyAndQueueEmail(db, {
    userId: input.user.id,
    category: "pr-scored",
    title,
    body,
    href,
    dedupeKey,
    recipientBanned: !recipientEligible,
    email: rendered
      ? {
          toEmail: input.user.email,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          templateKey: rendered.key,
          kind: rendered.kind,
        }
      : null,
  });
}

export async function notifyPrInvalidatedEvent(
  input: {
    user: RecipientUser;
    pullRequestId: string;
    prNumber: number;
    prTitle: string;
    repoFullName: string;
    reason: ScoreReason;
    eventSequence?: number;
  },
  db: NotificationEventDbClient = prisma,
) {
  const baseUrl = siteBaseUrl();
  const href = `/dashboard/prs?pr=${encodeURIComponent(input.pullRequestId)}`;
  const ctaUrl = `${baseUrl}${href}`;
  const reasonLabel = reasonTitle(input.reason);
  const title = `PR #${input.prNumber} invalidated`;
  const body = `Your pull request ${input.repoFullName}#${input.prNumber} ("${input.prTitle}") was invalidated: ${reasonLabel}.`;
  // Event-sequence keys separate distinct invalidation cycles (with or without prior score).
  const dedupeKey =
    input.eventSequence !== undefined
      ? `pr-invalidated:${input.pullRequestId}:${input.reason}:ev${input.eventSequence}`
      : `pr-invalidated:${input.pullRequestId}:${input.reason}`;
  const recipientEligible = isEligibleNotificationRecipient(input.user);
  const rendered = recipientEligible
    ? await renderTemplateEmail(db as OutboxDb, "pr.invalidated", {
        firstName: firstNameOf(input.user.name),
        siteUrl: baseUrl,
        prNumber: input.prNumber,
        repo: input.repoFullName,
        prTitle: input.prTitle,
        reason: reasonLabel,
        prsUrl: ctaUrl,
      })
    : null;

  return notifyAndQueueEmail(db, {
    userId: input.user.id,
    category: "pr-invalidated",
    title,
    body,
    href,
    dedupeKey,
    recipientBanned: !recipientEligible,
    email: rendered
      ? {
          toEmail: input.user.email,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          templateKey: rendered.key,
          kind: rendered.kind,
        }
      : null,
  });
}

export async function notifyBadgeEarnedEvent(
  input: {
    user: RecipientUser;
    seasonId: string;
    badgeKey: string;
    badgeName: string;
    badgeDescription: string;
  },
  db: NotificationEventDbClient = prisma,
) {
  const baseUrl = siteBaseUrl();
  const href = "/dashboard";
  const ctaUrl = `${baseUrl}${href}`;
  const title = `Badge earned: ${input.badgeName}`;
  const body = `You unlocked the "${input.badgeName}" badge (${input.badgeDescription}).`;
  const recipientEligible = isEligibleNotificationRecipient(input.user);
  const rendered = recipientEligible
    ? await renderTemplateEmail(db as OutboxDb, "badge.earned", {
        firstName: firstNameOf(input.user.name),
        siteUrl: baseUrl,
        badgeName: input.badgeName,
        badgeDescription: input.badgeDescription,
        dashboardUrl: ctaUrl,
      })
    : null;

  return notifyAndQueueEmail(db, {
    userId: input.user.id,
    category: "badge-earned",
    title,
    body,
    href,
    dedupeKey: `badge:${input.seasonId}:${input.badgeKey}`,
    recipientBanned: !recipientEligible,
    email: rendered
      ? {
          toEmail: input.user.email,
          subject: rendered.subject,
          text: rendered.text,
          html: rendered.html,
          templateKey: rendered.key,
          kind: rendered.kind,
        }
      : null,
  });
}
