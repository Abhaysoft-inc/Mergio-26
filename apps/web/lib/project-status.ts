import "server-only";
import { prisma, type ProjectStatus } from "@repo/db";
import { deliverAfterResponse, firstNameOf, queueEmail } from "./email";
import { statusInfo } from "./projects";

// Every project status change goes through changeProjectStatus(): it checks the transition,
// updates the status only if nobody changed it meanwhile, records the change in the review
// history and emails the project admin, all in one transaction. It does not check who is
// asking; callers do (the owner submits, organizers decide).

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
      if (repos === 0)
        throw new StatusChangeError(
          "A project needs at least one repo to be approved.",
        );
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

    // A maintainer who came through an invitation: keep the invitation's progress in step.
    const invitationStep = to === "SUBMITTED" ? "SUBMITTED" : to === "APPROVED" ? "APPROVED" : null;
    if (invitationStep) {
      const owner = await tx.project.findUniqueOrThrow({ where: { id: projectId }, select: { ownerId: true } });
      await tx.maintainerInvitation.updateMany({
        where: { userId: owner.ownerId, status: { in: ["REGISTERED", "SUBMITTED"] } },
        data: { status: invitationStep, projectId },
      });
    }

    await tx.projectReview.create({
      data: {
        projectId,
        actorId,
        fromStatus: from,
        toStatus: to,
        internalNote: internalNote?.trim() || null,
        publicReason: reason,
      },
    });

    const project = await tx.project.findUniqueOrThrow({
      where: { id: projectId },
      select: {
        name: true,
        slug: true,
        owner: { select: { id: true, email: true, name: true } },
      },
    });
    return queueEmail(tx, STATUS_TEMPLATE[to], {
      toEmail: project.owner.email,
      toUserId: project.owner.id,
      vars: {
        firstName: firstNameOf(project.owner.name),
        projectName: project.name,
        manageUrl: `${siteUrl()}/projects/${project.slug}/manage`,
        reason,
        installUrl: githubAppInstallUrl(),
      },
    });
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

// ---------------------------------------------------------------------------
// The status emails
// ---------------------------------------------------------------------------

const siteUrl = () =>
  (process.env.BETTER_AUTH_URL || "https://mergio.in").replace(/\/$/, "");

/** The GitHub App install page, once the app exists (F-06). */
export const githubAppInstallUrl = () => {
  const slug = process.env.GITHUB_APP_SLUG;
  return slug
    ? `https://github.com/apps/${encodeURIComponent(slug)}/installations/new`
    : null;
};

/** The email template for each status a project can move to (see packages/email). */
const STATUS_TEMPLATE: Record<ProjectStatus, string> = {
  DRAFT: "project.draft",
  SUBMITTED: "project.submitted",
  UNDER_REVIEW: "project.under_review",
  CHANGES_REQUESTED: "project.changes_requested",
  APPROVED: "project.approved",
  REJECTED: "project.rejected",
};

/** The template and variables telling the project admin whether a repo they added was accepted. */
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
  return {
    key: accept ? "project.repo_accepted" : "project.repo_rejected",
    vars: {
      firstName: firstNameOf(project.owner.name),
      projectName: project.name,
      repo,
      reason,
      manageUrl: `${siteUrl()}/projects/${project.slug}/manage`,
    },
  };
}
