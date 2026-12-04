"use server";

import { revalidatePath } from "next/cache";
import { prisma, type RegistrationStatus } from "@repo/db";
import {
  isEligibleNotificationRecipient,
  notifyAndQueueEmail,
  registrationDecisionDedupeKey,
} from "@repo/db/notifications";
import { enqueueJobs } from "@/lib/queue";
import { requireAdmin } from "@/lib/dal";
import { writeAuditLog } from "@/lib/audit";
import {
  deliverAfterResponse,
  firstNameOf,
  renderTemplateEmail,
  siteUrl,
} from "@/lib/email";

export type RegistrationReviewActionResult =
  | { ok: true; status: "APPROVED" | "REJECTED" }
  | { ok: false; error: string; currentStatus?: RegistrationStatus | null };

/**
 * Shared server-action handler for Super Admin registration approvals/rejections.
 * Preserves PR #107's `CONTRIBUTOR` role guard while combining optimistic locking
 * on `(id, status, reviewedAt)`, transactional notification + template-rendered
 * EmailOutbox queuing (`registrationDecisionDedupeKey`), and post-commit fast-path delivery.
 */
async function reviewRegistrationDecision(
  registrationId: string,
  decision: "APPROVED" | "REJECTED",
): Promise<RegistrationReviewActionResult> {
  const admin = await requireAdmin();

  const registration = await prisma.registration.findUnique({
    where: { id: registrationId },
    include: { user: { select: { id: true, name: true, email: true, bannedAt: true } } },
  });
  if (!registration) {
    return { ok: false, error: "Registration not found.", currentStatus: null };
  }
  // PR #107 guard: only mentor and maintainer registrations are reviewed.
  if (registration.role === "CONTRIBUTOR") {
    return {
      ok: false,
      error: "Contributor registrations do not require review.",
      currentStatus: registration.status,
    };
  }
  if (registration.status === decision) {
    return { ok: true, status: decision };
  }

  const roleName = registration.role === "MENTOR" ? "mentor" : "maintainer";
  const webUrl = siteUrl();
  const approved = decision === "APPROVED";

  const subject = approved
    ? `You're approved as a Mergio ${roleName}`
    : `Your Mergio ${roleName} registration`;
  const body = approved
    ? `You're approved as a ${roleName} for Mergio. ${
        registration.role === "MENTOR"
          ? "Once a project admin adds you to their project, its review queue appears on your dashboard."
          : "You can submit your project from your dashboard."
      }`
    : `Thanks for registering as a ${roleName} for Mergio. The team couldn't approve it this time. You can still take part as a contributor.`;

  const templateKey =
    decision === "REJECTED"
      ? "registration.rejected"
      : registration.role === "MENTOR"
        ? "registration.mentor_approved"
        : "registration.maintainer_approved";

  // Find assigned projects before transaction when revoking a mentor.
  let affectedProjects: { projectId: string }[] = [];
  if (!approved && registration.role === "MENTOR") {
    affectedProjects = await prisma.projectMentor.findMany({
      where: { userId: registration.userId },
      select: { projectId: true },
    });
  }

  const outcome = await prisma.$transaction(async (tx) => {
    // Optimistic lock prevents duplicate notifications/emails when two admins race.
    const { count } = await tx.registration.updateMany({
      where: {
        id: registrationId,
        status: registration.status,
        reviewedAt: registration.reviewedAt,
      },
      data: {
        status: decision,
        reviewedAt: new Date(),
        reviewedById: admin.id,
      },
    });
    if (count === 0) {
      const latest = await tx.registration.findUnique({
        where: { id: registrationId },
        select: { status: true },
      });
      return { conflicted: true as const, currentStatus: latest?.status ?? null };
    }

    if (!approved && registration.role === "MENTOR" && affectedProjects.length > 0) {
      await tx.projectMentor.updateMany({
        where: { userId: registration.userId },
        data: { userId: null },
      });
    }

    const rendered = await renderTemplateEmail(tx, templateKey, {
      firstName: firstNameOf(registration.user.name),
      role: roleName,
      siteUrl: webUrl,
      dashboardUrl: `${webUrl}/dashboard`,
    });

    const notified = await notifyAndQueueEmail(tx, {
      userId: registration.user.id,
      category: "registration-status",
      title: subject,
      body,
      href: "/dashboard",
      dedupeKey: registrationDecisionDedupeKey(
        registrationId,
        decision,
        registration.reviewedAt,
      ),
      recipientBanned: !isEligibleNotificationRecipient(registration.user),
      email: rendered
        ? {
            toEmail: registration.user.email,
            subject: rendered.subject,
            text: rendered.text,
            html: rendered.html,
            templateKey: rendered.key,
            kind: rendered.kind,
          }
        : null,
    });
    return { conflicted: false as const, emailId: notified.emailId };
  });

  if (outcome.conflicted) {
    revalidatePath("/queues/projects");
    revalidatePath("/queues/mentors");
    revalidatePath(`/users/${registration.userId}`);
    if (outcome.currentStatus === decision) {
      return { ok: true, status: decision };
    }
    return {
      ok: false,
      error: outcome.currentStatus
        ? `Someone reviewed this registration meanwhile (currently ${outcome.currentStatus}).`
        : "Registration not found.",
      currentStatus: outcome.currentStatus,
    };
  }

  deliverAfterResponse([outcome.emailId]);

  if (registration.role === "MENTOR") {
    const mentorProjects = approved
      ? await prisma.projectMentor.findMany({
          where: { userId: registration.userId },
          select: { projectId: true },
        })
      : affectedProjects;

    await enqueueJobs([
      { kind: "USER_RESCORE", payload: { userId: registration.userId } },
      ...mentorProjects.map((row) => ({ kind: "MENTOR_ACCESS" as const, payload: { projectId: row.projectId } })),
    ]);
  }

  await writeAuditLog({
    actorId: admin.id,
    action: approved ? "APPROVE_REGISTRATION" : "REJECT_REGISTRATION",
    entity: "Registration",
    entityId: registrationId,
    before: { status: registration.status },
    after: { status: decision, role: registration.role },
  });

  revalidatePath("/queues/projects");
  revalidatePath("/queues/mentors");
  revalidatePath(`/users/${registration.userId}`);
  return { ok: true, status: decision };
}

export async function approveRegistration(
  registrationId: string,
): Promise<RegistrationReviewActionResult> {
  return reviewRegistrationDecision(registrationId, "APPROVED");
}

export async function rejectRegistration(
  registrationId: string,
): Promise<RegistrationReviewActionResult> {
  return reviewRegistrationDecision(registrationId, "REJECTED");
}
