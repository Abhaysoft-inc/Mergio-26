"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/lib/auth";

/**
 * Signs out everywhere on mergio.in: the session is shared with the web app (one cookie for
 * .mergio.in), so this ends it there too. Better Auth deletes the session row and, through the
 * nextCookies() plugin, clears the cookie for the whole domain.
 */
export async function signOutAction() {
  await auth.api.signOut({ headers: await headers() });
  redirect("/login");
}
