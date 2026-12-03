"use server";

import { resubscribe, unsubscribe, validUnsubscribe } from "@/lib/email-preferences";

export type UnsubscribeState = { done?: "unsubscribed" | "resubscribed"; error?: string };

export async function unsubscribeAction(_prev: UnsubscribeState, formData: FormData): Promise<UnsubscribeState> {
  const email = formData.get("email")?.toString() ?? "";
  const token = formData.get("token")?.toString() ?? "";
  if (!validUnsubscribe(email, token)) return { error: "This unsubscribe link isn't valid." };
  if (formData.get("intent") === "resubscribe") {
    await resubscribe(email);
    return { done: "resubscribed" };
  }
  await unsubscribe(email);
  return { done: "unsubscribed" };
}
