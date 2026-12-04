import "server-only";
import { cache } from "react";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@repo/db";
import { auth } from "./auth";

// Data-access layer for the admin dashboard. Every page and server action that
// needs an authenticated admin must call requireAdmin().

const adminLogins = new Set(
  (process.env.ADMIN_GITHUB_LOGINS ?? "")
    .split(",")
    .map((login) => login.trim().toLowerCase())
    .filter(Boolean),
);

/** Current session, deduplicated per request. */
export const getSession = cache(async () =>
  auth.api.getSession({ headers: await headers() }),
);

/**
 * Returns the signed-in user only if isAdmin === true.
 * Redirects to /login for no session, /unauthorized for non-admins.
 */
export async function requireAdmin() {
  const session = await getSession();
  if (!session) redirect("/login");

  const user = session.user as typeof session.user & {
    githubLogin?: string | null;
    isAdmin: boolean;
  };

  // Banned people never get in, even if they still hold isAdmin.
  const banned = await prisma.user.findUnique({ where: { id: user.id }, select: { bannedAt: true } });
  if (banned?.bannedAt) redirect("/unauthorized");

  // 1. If session already has isAdmin, allow immediately
  if (user.isAdmin) return user;

  // 2. Check if GitHub login matches ADMIN_GITHUB_LOGINS
  const sessionLogin = user.githubLogin?.toLowerCase();

  if (sessionLogin && adminLogins.has(sessionLogin)) {
    await prisma.user.update({
      where: { id: user.id },
      data: { isAdmin: true },
    });
    user.isAdmin = true;
    return user;
  }

  // 3. Fallback: Check database directly in case user was updated in DB
  const dbUser = await prisma.user.findUnique({
    where: { id: user.id },
    select: { isAdmin: true, githubLogin: true },
  });

  if (dbUser?.isAdmin) {
    user.isAdmin = true;
    return user;
  }

  const dbLogin = dbUser?.githubLogin?.toLowerCase();

  if (dbLogin && adminLogins.has(dbLogin)) {
    await prisma.user.update({
      where: { id: user.id },
      data: { isAdmin: true },
    });
    user.isAdmin = true;
    return user;
  }

  redirect("/unauthorized");
}

/** requireAdmin(), plus whether they are a Super Admin (only they may unfinalize the leaderboard). */
export async function requireAdminWithRole() {
  const user = await requireAdmin();
  const row = await prisma.user.findUnique({ where: { id: user.id }, select: { isSuperAdmin: true } });
  return { ...user, isAdmin: true as const, isSuperAdmin: row?.isSuperAdmin === true };
}
