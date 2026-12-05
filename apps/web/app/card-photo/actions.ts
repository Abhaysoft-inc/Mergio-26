"use server";

import { revalidatePath } from "next/cache";
import {
  resetCardPhoto,
  saveCardPhoto,
  chooseInitials,
} from "@/lib/card-photo";
import { requireUser } from "@/lib/dal";

export type PhotoState = { error?: string; done?: string };

function refresh(login: string | null | undefined) {
  revalidatePath("/card-photo");
  revalidatePath("/dashboard");
  if (login) {
    revalidatePath(`/id/${login}`);
    revalidatePath(`/team/${login}`);
  }
}

/** Saves the photo the browser cropped (512×512 JPEG as a data URL). */
export async function saveCardPhotoAction(
  dataUrl: string,
): Promise<PhotoState> {
  const user = await requireUser("/card-photo");
  const error = await saveCardPhoto(user.id, dataUrl);
  if (error) return { error };
  refresh(user.githubLogin);
  return { done: "Photo saved. Your cards use it now." };
}

export async function chooseInitialsAction(): Promise<PhotoState> {
  const user = await requireUser("/card-photo");
  await chooseInitials(user.id);
  refresh(user.githubLogin);
  return { done: "Your cards show your initials now." };
}

export async function chooseGithubPhotoAction(): Promise<PhotoState> {
  const user = await requireUser("/card-photo");
  await resetCardPhoto(user.id);
  refresh(user.githubLogin);
  return { done: "Your cards use your GitHub photo again." };
}
