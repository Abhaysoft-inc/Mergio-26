"use server";

import { prisma } from "@repo/db";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { writeAuditLog } from "@/lib/audit";
import { requireAdmin } from "@/lib/dal";
import { newTeamCode } from "@/lib/team-codes";
import {
  inviteTeamMembers,
  parseTeamInviteLines,
  resendTeamInvite,
  type TeamInviteSummary,
} from "@/lib/team-invites";

export type CreateCodesState = {
  error?: string;
  codes?: { code: string; title: string }[];
};
export type ActionState = { error?: string; done?: string };

const createSchema = z.object({
  title: z
    .string()
    .trim()
    .min(2, "Write the role shown on the card.")
    .max(40, "Keep the role under 40 characters."),
  team: z
    .string()
    .trim()
    .max(30, "Keep the team name under 30 characters.")
    .optional(),
  count: z.coerce
    .number()
    .int()
    .min(1)
    .max(50, "Create at most 50 codes at a time."),
  maxUses: z.coerce
    .number()
    .int()
    .min(1)
    .max(500, "A code can be used at most 500 times."),
  expiresInDays: z.coerce.number().int().min(0).max(365).optional(),
});

/** Creates `count` codes with the same role; each can be used `maxUses` times. */
export async function createTeamCodesAction(
  _prev: CreateCodesState,
  formData: FormData,
): Promise<CreateCodesState> {
  const admin = await requireAdmin();
  const parsed = createSchema.safeParse({
    title: formData.get("title"),
    team: formData.get("team") || undefined,
    count: formData.get("count") || 1,
    maxUses: formData.get("maxUses") || 1,
    expiresInDays: formData.get("expiresInDays") || undefined,
  });
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { title, team, count, maxUses, expiresInDays } = parsed.data;
  const expiresAt = expiresInDays
    ? new Date(Date.now() + expiresInDays * 86_400_000)
    : null;

  const codes: string[] = [];
  while (codes.length < count) {
    const code = newTeamCode();
    // A collision is practically impossible, but the unique index decides.
    const created = await prisma.teamCode
      .create({
        data: {
          code,
          title,
          team: team || null,
          maxUses,
          expiresAt,
          createdById: admin.id,
        },
      })
      .catch(() => null);
    if (created) {
      codes.push(code);
      await writeAuditLog({
        actorId: admin.id,
        action: "team_code.create",
        entity: "TeamCode",
        entityId: created.id,
        after: { code, title, team, maxUses, expiresAt },
      });
    }
  }
  revalidatePath("/team");
  return { codes: codes.map((code) => ({ code, title })) };
}

export async function revokeTeamCodeAction(id: string): Promise<ActionState> {
  const admin = await requireAdmin();
  const { count } = await prisma.teamCode.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (count === 0) return { error: "Already revoked." };
  await writeAuditLog({
    actorId: admin.id,
    action: "team_code.revoke",
    entity: "TeamCode",
    entityId: id,
  });
  revalidatePath("/team");
  return {
    done: "Revoked: the code no longer works. People who already used it keep their card.",
  };
}

/** Removes someone from the organizing team: their card and its page stop existing. */
export async function removeTeamMemberAction(id: string): Promise<ActionState> {
  const admin = await requireAdmin();
  const member = await prisma.teamMember.findUnique({
    where: { id },
    include: { user: { select: { githubLogin: true } } },
  });
  if (!member) return { error: "Already removed." };
  await prisma.teamMember.delete({ where: { id } });
  await writeAuditLog({
    actorId: admin.id,
    action: "team_member.remove",
    entity: "TeamMember",
    entityId: id,
    before: {
      login: member.user.githubLogin,
      title: member.title,
      team: member.team,
    },
  });
  revalidatePath("/team");
  return { done: "Removed from the team." };
}

// ------------------------------------------------------------ invite by email

export type InviteTeamState = { error?: string; summary?: TeamInviteSummary };

const inviteDefaults = z.object({
  defaultTitle: z
    .string()
    .trim()
    .max(40, "Keep the designation under 40 characters.")
    .optional(),
  defaultTeam: z
    .string()
    .trim()
    .max(30, "Keep the team under 30 characters.")
    .optional(),
  expiresInDays: z.coerce.number().int().min(0).max(365).optional(),
});

/** Creates a personal single-use code for each person and emails it to them. */
export async function inviteTeamAction(
  _prev: InviteTeamState,
  formData: FormData,
): Promise<InviteTeamState> {
  const admin = await requireAdmin();
  const { lines, errors } = parseTeamInviteLines(
    formData.get("people")?.toString() ?? "",
  );
  if (errors.length) return { error: errors.join(" ") };
  if (lines.length === 0) return { error: "Add at least one email address." };
  if (lines.length > 200)
    return { error: "Invite at most 200 people at a time." };
  const parsed = inviteDefaults.safeParse({
    defaultTitle: formData.get("defaultTitle") || undefined,
    defaultTeam: formData.get("defaultTeam") || undefined,
    expiresInDays: formData.get("expiresInDays") || undefined,
  });
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  const { defaultTitle, defaultTeam, expiresInDays } = parsed.data;

  const summary = await inviteTeamMembers(admin, {
    lines,
    defaultTitle: defaultTitle || null,
    defaultTeam: defaultTeam || null,
    expiresAt: expiresInDays
      ? new Date(Date.now() + expiresInDays * 86_400_000)
      : null,
  });
  if (summary.invited.length) {
    await writeAuditLog({
      actorId: admin.id,
      action: "team_code.invite",
      entity: "TeamCode",
      entityId: "batch",
      after: { invited: summary.invited },
    });
  }
  revalidatePath("/team");
  return { summary };
}

export async function resendTeamInviteAction(id: string): Promise<ActionState> {
  const admin = await requireAdmin();
  const error = await resendTeamInvite(admin, id);
  if (error) return { error };
  await writeAuditLog({
    actorId: admin.id,
    action: "team_code.resend",
    entity: "TeamCode",
    entityId: id,
  });
  revalidatePath("/team");
  return { done: "Sent again." };
}
