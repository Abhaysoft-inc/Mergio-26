import { getSessionCookie } from "better-auth/cookies";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { loginPath } from "@/lib/login-redirect";

// Pages that need a session. Optimistic check only: it looks for the session cookie and never
// touches the database. A forged, expired or revoked cookie gets past here and is rejected by
// requireUser() in lib/dal.ts, which also does the role checks (RBAC).
const PROTECTED = [
  /^\/dashboard(\/|$)/,
  /^\/notifications(\/|$)/,
  /^\/profile(\/|$)/,
  /^\/projects\/new$/,
  /^\/projects\/[^/]+\/manage$/,
  /^\/admin(\/|$)/,
  /^\/team\/join$/,
  /^\/card-photo$/,
];

const AUTH_COOKIE = /^(__Secure-)?better-auth\./;

/**
 * Better Auth cookie names the browser sent more than once.
 *
 * Since AUTH_COOKIE_DOMAIN (.mergio.in), sign-in cookies are set for the whole domain. Browsers
 * that signed in before that still hold the old ones, set for mergio.in only, and send both:
 * oldest first. Better Auth reads the first, so after signing out and in again the dead old
 * session wins and the person looks signed out however often they sign in.
 */
function duplicatedAuthCookies(header: string | null) {
  const seen = new Set<string>();
  const duplicated = new Set<string>();
  for (const part of (header ?? "").split(";")) {
    const name = part.slice(0, part.indexOf("=")).trim();
    if (!AUTH_COOKIE.test(name)) continue;
    if (seen.has(name)) duplicated.add(name);
    seen.add(name);
  }
  return duplicated;
}

/** The Cookie header with only the last (newest) value of each name in `names`. */
function keepNewest(header: string, names: Set<string>) {
  const parts = header.split(";").map((part) => part.trim()).filter(Boolean);
  const lastIndex = new Map<string, number>();
  parts.forEach((part, index) => lastIndex.set(part.slice(0, part.indexOf("=")), index));
  return parts
    .filter((part, index) => {
      const name = part.slice(0, part.indexOf("="));
      return !names.has(name) || lastIndex.get(name) === index;
    })
    .join("; ");
}

export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;

  let response: NextResponse | undefined;
  const cookieHeader = request.headers.get("cookie");
  const duplicated = process.env.AUTH_COOKIE_DOMAIN ? duplicatedAuthCookies(cookieHeader) : new Set<string>();

  if (duplicated.size > 0) {
    // This request uses the newest cookies, and the old copies are deleted: a Set-Cookie
    // without Domain only matches the old mergio.in-only cookie, never the .mergio.in one.
    const headers = new Headers(request.headers);
    headers.set("cookie", keepNewest(cookieHeader ?? "", duplicated));
    response = NextResponse.next({ request: { headers } });
    for (const name of duplicated) {
      response.headers.append(
        "set-cookie",
        `${name}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax${name.startsWith("__Secure-") ? "; Secure" : ""}`,
      );
    }
  }

  if (PROTECTED.some((pattern) => pattern.test(pathname)) && !getSessionCookie(request)) {
    if (pathname.startsWith("/projects")) {
      return NextResponse.redirect(new URL("/register?role=maintainer", request.url));
    }
    return NextResponse.redirect(new URL(loginPath(pathname + search), request.url));
  }
  return response ?? NextResponse.next();
}

export const config = {
  // Every page and API route (the duplicate-cookie cleanup), but not static files.
  matcher: ["/((?!_next/static|_next/image|favicon\\.ico|.*\\.(?:png|jpe?g|gif|svg|webp|ico|txt|xml|woff2?)$).*)"],
};
