"use server";

import { verifyBoard, type Verification } from "@repo/scoring/server";
import { istWeekKey } from "@repo/scoring";
import { revalidatePath } from "next/cache";
import { writeAuditLog } from "@/lib/audit";
import { addCollege, mapCollegeAlias } from "@/lib/colleges";
import { requireAdmin, requireAdminWithRole } from "@/lib/dal";
import { LEADERBOARD_ACTIONS, runLeaderboardAction, type LeaderboardAction } from "@/lib/leaderboard";
import { activeSeason } from "@/lib/season";

export type AdminState = { error?: string; done?: string };

export async function leaderboardAction(action: LeaderboardAction): Promise<AdminState> {
  // A bound argument comes from the client like any other, so check it.
  if (!LEADERBOARD_ACTIONS.includes(action)) return { error: "Unknown action." };
  const admin = await requireAdminWithRole();
  const season = await activeSeason();
  const result = await runLeaderboardAction(admin, action);
  if (!result.ok) return { error: result.message };
  if (season) {
    await writeAuditLog({
      actorId: admin.id,
      action: `LEADERBOARD_${action.toUpperCase()}`,
      entity: "Season",
      entityId: season.id,
    });
  }
  revalidatePath("/leaderboard");
  return { done: result.message };
}

export type VerifyState = { error?: string; results?: Verification[] };

/** Compares the main live boards in Redis with a fresh SQL computation. */
export async function verifyAction(): Promise<VerifyState> {
  await requireAdmin();
  const season = await activeSeason();
  if (!season) return { error: "There is no active season." };
  const now = new Date();
  const results = [];
  for (const board of [
    { family: "overall" as const },
    { family: "weekly" as const, week: istWeekKey(now) },
    { family: "colleges" as const },
    { family: "mentors" as const },
  ]) {
    results.push(await verifyBoard(season.id, board, now));
  }
  return { results };
}

export async function mapCollegeAction(label: string, _prev: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requireAdmin();
  const collegeId = formData.get("collegeId")?.toString() ?? "";
  if (!collegeId) return { error: "Pick a college from the suggestions." };
  const result = await mapCollegeAlias(label, collegeId, admin.id);
  if (!result.ok) return { error: result.message };
  await writeAuditLog({
    actorId: admin.id,
    action: "MAP_COLLEGE_ALIAS",
    entity: "College",
    entityId: collegeId,
    after: { label, mapped: result.mapped },
  });
  revalidatePath("/leaderboard");
  return { done: `Mapped ${result.mapped} ${result.mapped === 1 ? "profile" : "profiles"}.` };
}

export async function addCollegeAction(_prev: AdminState, formData: FormData): Promise<AdminState> {
  const admin = await requireAdmin();
  const text = (name: string) => formData.get(name)?.toString() ?? "";
  const result = await addCollege({ name: text("name"), state: text("state"), city: text("city") });
  if (!result.ok) return { error: result.message };
  await writeAuditLog({
    actorId: admin.id,
    action: "ADD_COLLEGE",
    entity: "College",
    entityId: result.college.id,
    after: result.college,
  });
  revalidatePath("/leaderboard");
  return { done: `Added ${result.college.name}.` };
}
