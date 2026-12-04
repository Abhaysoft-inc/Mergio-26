"use server";

import { redirect } from "next/navigation";
import { requireUser } from "@/lib/dal";
import { claimTeamCode } from "@/lib/team-card";

export type JoinTeamState = { error?: string };

/** Claims an organizing-team code for the signed-in person and opens their team card. */
export async function joinTeamAction(
  _prev: JoinTeamState,
  formData: FormData,
): Promise<JoinTeamState> {
  const user = await requireUser("/team/join");
  const result = await claimTeamCode(
    user.id,
    formData.get("code")?.toString() ?? "",
  );
  if (!result.ok) return { error: result.error };
  redirect(`/team/${user.githubLogin}?joined=1`);
}
