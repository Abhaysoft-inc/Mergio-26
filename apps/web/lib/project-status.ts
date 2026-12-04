import "server-only";
import { prisma, type ProjectStatus } from "@repo/db";
import {
  isEligibleNotificationRecipient,
  notifyAndQueueEmail,
} from "@repo/db/notifications";
import { deliverAfterResponse, firstNameOf, renderTemplateEmail, siteUrl } from "./email";
import { statusInfo } from "./projects";

// Every project status change goes through changeProjectStatus(): it validates the transition,
// updates status only if unchanged concurrently, updates MaintainerInvitation progress (PR #111),
// records review history, renders the customizable @repo/email template, and creates both the
// in-app Notification and EmailOutbox row in the same transaction.

/** Allowed moves. The project admin submits and resubmits; organizers do the rest. */
export const TRANSITIONS: Record<ProjectStatus, readonly ProjectStatus[]> = {
  DRAFT: ["SUBMITTED"],
  SUBMITTED: ["UNDER_REVIEW", "CHANGES_REQUESTED", "APPROVED", "REJECTED"],
  UNDER_REVIEW: ["CHANGES_REQUESTED", "APPROVED", "REJECTED"],
  CHANGES_REQUESTED: ["SUBMITTED"],
  APPROVED: [],
  REJECTED: [],
};

/** Decisions that must tell the project admin why. */
export const NEEDS_PUBLIC_REASON: readonly ProjectStatus[] = [
  "CHANGES_REQUESTED",
  "REJECTED",
];

export class StatusChangeError extends Error {}

export const githubAppInstallUrl = () => {
  const slug = process.env.GITHUB_APP_SLUG;
  return slug
    ? `https://github.com/apps/${encodeURIComponent(slug)}/installations/new`
    : null;
};

/** The @repo/email template key for each project status transition. */
const STATUS_TEMPLATE: Record<ProjectStatus, string> = {
  DRAFT: "project.draft",
  SUBMITTED: "project.submitted",
  UNDER_REVIEW: "project.under_review",
  CHANGES_REQUESTED: "project.changes_requested",
  APPROVED: "project.approved",
  REJECTED: "project.rejected",
};

function statusNotificationCopy(name: string, status: ProjectStatus, reason: string | null) {
  const copy: Record<ProjectStatus, { title: string; summary: string }> = {
    DRAFT: {
      title: `${name} is back to draft`,
      summary: `${name} is back to draft. You can edit it and submit again.`,
    },
    SUBMITTED: {
      title: `We received ${name}`,
      summary: `Thanks for submitting ${name} to Mergio. The team will review it and email you when its status changes.`,
    },
    UNDER_REVIEW: {
      title: `${name} is under review`,
      summary: `The Mergio team has started reviewing ${name}.`,
    },
    CHANGES_REQUESTED: {
      title: `Changes requested for ${name}`,
      summary: `The Mergio team reviewed ${name} and asked for a few changes before it can be approved.`,
    },
    APPROVED: {
      title: `${name} is approved for Mergio`,
      summary: `Good news: ${name} is approved and now listed on Mergio.`,
    },
    REJECTED: {
      title: `Update on ${name}`,
      summary: `Thank you for applying with ${name}. The Mergio team could not approve it for this season.`,
    },
  };
  const base = copy[status];
  return {
    title: base.title,
    body: reason ? `${base.summary} Reason: ${reason}` : base.summary,
  };
}

export async function changeProjectStatus({
  projectId,
  from,
  to,
  actorId,
  internalNote,
  publicReason,
}: {
  projectId: string;
  /** The status the caller saw; the change fails if the project has moved on since. */
  from: ProjectStatus;
  to: ProjectStatus;
  actorId: string;
  internalNote?: string | null;
  publicReason?: string | null;
}) {
  if (!TRANSITIONS[from].includes(to)) {
    throw new StatusChangeError(
      `A project can't go from ${statusInfo[from].label} to ${statusInfo[to].label}.`,
    );
  }
  const reason = publicReason?.trim() || null;
  if (NEEDS_PUBLIC_REASON.includes(to) && !reason) {
    throw new StatusChangeError(
      "Give the project admin a reason they will see.",
    );
  }

  const emailId = await prisma.$transaction(async (tx) => {
    if (to === "APPROVED") {
      // A project never goes live without a repo to track.
      const repos = await tx.projectRepo.count({
        where: { projectId, removedAt: null, approval: { not: "REJECTED" } },
      });
      if (repos === 0) {
        throw new StatusChangeError(
          "A project needs at least one repo to be approved.",
        );
      }
    }

    const now = new Date();
    const { count } = await tx.project.updateMany({
      where: { id: projectId, status: from },
      data: {
        status: to,
        // The reason shown to the PA belongs to the latest decision; anything else clears it.
        publicReason:
          NEEDS_PUBLIC_REASON.includes(to) || to === "APPROVED" ? reason : null,
        ...(to === "SUBMITTED" ? { submittedAt: now } : {}),
        ...(to === "APPROVED" ? { approvedAt: now } : {}),
      },
    });
    if (count === 0) {
      throw new StatusChangeError(
        "Someone changed this project meanwhile. Reload and try again.",
      );
    }

    if (to === "APPROVED") {
      // Repos in the application are accepted together with the project.
      await tx.projectRepo.updateMany({
        where: { projectId, removedAt: null, approval: "PENDING" },
        data: { approval: "APPROVED" },
      });
    }

    // Keep invited maintainers' invitation progression in step with project milestones (PR #111).
    const invitationStep = to === "SUBMITTED" ? "SUBMITTED" : to === "APPROVED" ? "APPROVED" : null;
    if (invitationStep) {
      const owner = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { ownerId: true } });
      await tx.maintainerInvitation.updateMany({
        where: { userId: owner.ownerId, status: { in: ["REGISTERED", "SUBMITTED"] } },
        data: { status: invitationStep, projectId },
      });
    }

    const review = await tx.projectReview.create({
      data: {
        projectId,
        actorId,
        fromStatus: from,
        toStatus: to,
        internalNote: internalNote?.trim() || null,
        publicReason: reason,
      },
      select: { id: true },
    });

    const project = await tx.project.findUniqueOrThrow({
      where: { id: projectId },
      select: {
        name: true,
        slug: true,
        owner: { select: { id: true, email: true, name: true, bannedAt: true } },
      },
    });

    const copy = statusNotificationCopy(project.name, to, reason);
    const manageUrl = `${siteUrl()}/projects/${project.slug}/manage`;
    const rendered = await renderTemplateEmail(tx, STATUS_TEMPLATE[to], {
      firstName: firstNameOf(project.owner.name),
      siteUrl: siteUrl(),
      projectName: project.name,
      manageUrl,
      reason,
      installUrl: githubAppInstallUrl(),
    });

    // Queue notification + email atomically keyed by ProjectReview.id to avoid duplicate alerts.
    const notified = await notifyAndQueueEmail(tx, {
      userId: project.owner.id,
      category: "project-status",
      title: copy.title,
      body: copy.body,
      href: `/projects/${project.slug}/manage`,
      dedupeKey: `project-status:${review.id}`,
      recipientBanned: !isEligibleNotificationRecipient(project.owner),
      email: rendered
        ? {
            toEmail: project.owner.email,
            subject: rendered.subject,
            text: rendered.text,
            html: rendered.html,
            templateKey: rendered.key,
            kind: rendered.kind,
          }
        : null,
    });
    return notified.emailId;
  });

  deliverAfterResponse([emailId]);
}

/** A reviewer note with no status change. Organizers only see it. */
export async function addReviewNote(
  projectId: string,
  actorId: string,
  note: string,
) {
  const text = note.trim();
  if (!text) throw new StatusChangeError("Write a note first.");
  await prisma.projectReview.create({
    data: { projectId, actorId, internalNote: text },
  });
}

/** Template payload + notification summary telling the PA whether an added repo was accepted. */
export function repoDecisionEmail({
  project,
  repo,
  accept,
  reason,
}: {
  project: { name: string; slug: string; owner: { name: string } };
  repo: string;
  accept: boolean;
  reason: string | null;
}) {
  const title = accept
    ? `${repo} is now part of ${project.name}`
    : `${repo} was not added to ${project.name}`;
  return {
    key: accept ? "project.repo_accepted" : "project.repo_rejected",
    title,
    body: reason ? `${title}. Reason: ${reason}` : title,
    vars: {
      firstName: firstNameOf(project.owner.name),
      siteUrl: siteUrl(),
      projectName: project.name,
      repo,
      reason,
      manageUrl: `${siteUrl()}/projects/${project.slug}/manage`,
    },
  };
}
