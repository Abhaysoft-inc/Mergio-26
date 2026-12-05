import "server-only";
import { prisma } from "@repo/db";
import { z } from "zod";
import {
  deliverAfterResponse,
  firstNameOf,
  queueEmail,
  siteUrl,
} from "./emails/send";
import { newTeamCode, teamCodeStatus } from "./team-codes";

// Organizing team invitations by email: each person gets their own single-use code (TeamCode with
// email and name) and a "team.invitation" email with a link that fills the code in for them.

export type TeamInviteLine = {
  email: string;
  name: string | null;
  title: string | null;
  team: string | null;
};
export type TeamInviteSummary = {
  invited: string[];
  skipped: { email: string; reason: string }[];
};

const emailSchema = z.string().trim().toLowerCase().email();

export const joinUrl = (code: string) =>
  `${siteUrl()}/team/join?code=${encodeURIComponent(code)}`;

/** One person per line: email, name, designation, team (all but the email optional). */
export function parseTeamInviteLines(text: string): {
  lines: TeamInviteLine[];
  errors: string[];
} {
  const lines: TeamInviteLine[] = [];
  const errors: string[] = [];
  text
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .forEach((line, index) => {
      const [first = "", name = "", title = "", team = ""] = line
        .split(/[,;\t]/)
        .map((part) => part.trim());
      const email = emailSchema.safeParse(first);
      if (!email.success) {
        errors.push(`Line ${index + 1}: "${first}" isn't an email address.`);
        return;
      }
      if (title.length > 40)
        errors.push(
          `Line ${index + 1}: keep the designation under 40 characters.`,
        );
      if (team.length > 30)
        errors.push(`Line ${index + 1}: keep the team under 30 characters.`);
      lines.push({
        email: email.data,
        name: name.slice(0, 100) || null,
        title: title || null,
        team: team || null,
      });
    });
  return { lines, errors };
}

function vars(
  code: {
    code: string;
    title: string;
    team: string | null;
    name: string | null;
  },
  inviter: string,
) {
  return {
    firstName: firstNameOf(code.name),
    inviterName: firstNameOf(inviter),
    title: code.title,
    team: code.team,
    code: code.code,
    joinUrl: joinUrl(code.code),
  };
}

export async function inviteTeamMembers(
  admin: { id: string; name: string },
  input: {
    lines: TeamInviteLine[];
    defaultTitle: string | null;
    defaultTeam: string | null;
    expiresAt: Date | null;
  },
): Promise<TeamInviteSummary> {
  const summary: TeamInviteSummary = { invited: [], skipped: [] };
  const emailIds: (string | null)[] = [];
  const seen = new Set<string>();
  const now = new Date();

  for (const line of input.lines) {
    if (seen.has(line.email)) continue;
    seen.add(line.email);
    const title = line.title ?? input.defaultTitle;
    if (!title) {
      summary.skipped.push({
        email: line.email,
        reason: "no designation (add it on the line or as the default)",
      });
      continue;
    }

    const [member, openCodes] = await Promise.all([
      prisma.teamMember.findFirst({
        where: { user: { email: line.email } },
        select: { title: true },
      }),
      prisma.teamCode.findMany({
        where: { email: line.email, revokedAt: null },
      }),
    ]);
    if (member) {
      summary.skipped.push({
        email: line.email,
        reason: `already on the team (${member.title})`,
      });
      continue;
    }
    if (openCodes.some((code) => teamCodeStatus(code, now) === "active")) {
      summary.skipped.push({
        email: line.email,
        reason: "already invited; use Resend",
      });
      continue;
    }

    // A code collision is practically impossible; if the unique index ever says so, the whole
    // transaction is retried with a new code.
    let emailId: string | null;
    for (let attempt = 0; ; attempt++) {
      try {
        emailId = await prisma.$transaction(async (tx) => {
          const code = await tx.teamCode.create({
            data: {
              code: newTeamCode(),
              title,
              team: line.team ?? input.defaultTeam,
              maxUses: 1,
              expiresAt: input.expiresAt,
              email: line.email,
              name: line.name,
              sentAt: now,
              sentCount: 1,
              createdById: admin.id,
            },
          });
          return queueEmail(tx, "team.invitation", {
            toEmail: line.email,
            vars: vars(code, admin.name),
          });
        });
        break;
      } catch (error) {
        const duplicateCode = (error as { code?: string }).code === "P2002";
        if (!duplicateCode || attempt >= 4) throw error;
      }
    }
    emailIds.push(emailId);
    summary.invited.push(line.email);
  }

  deliverAfterResponse(emailIds);
  return summary;
}

/** Sends the same code again to the person it was emailed to. */
export async function resendTeamInvite(
  admin: { id: string; name: string },
  id: string,
) {
  const code = await prisma.teamCode.findUnique({ where: { id } });
  if (!code?.email) return "This code wasn't emailed to anyone.";
  if (teamCodeStatus(code) !== "active")
    return "Only unused, active codes can be resent.";
  const emailId = await prisma.$transaction(async (tx) => {
    await tx.teamCode.update({
      where: { id },
      data: { sentAt: new Date(), sentCount: { increment: 1 } },
    });
    return queueEmail(tx, "team.invitation", {
      toEmail: code.email!,
      vars: vars(code, admin.name),
    });
  });
  deliverAfterResponse([emailId]);
  return null;
}
