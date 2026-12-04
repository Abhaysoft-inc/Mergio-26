import type { NextRequest } from "next/server";
import { unsubscribe, validUnsubscribe } from "@/lib/email-preferences";

// One-click unsubscribe (RFC 8058): mail apps POST here from the List-Unsubscribe header of
// announcements and invitations. A GET (someone opening the link) goes to the confirmation page.

export async function POST(request: NextRequest) {
  const email = request.nextUrl.searchParams.get("email");
  const token = request.nextUrl.searchParams.get("token");
  if (!email || !validUnsubscribe(email, token)) {
    return Response.json({ error: "Invalid unsubscribe link." }, { status: 400 });
  }
  await unsubscribe(email);
  return Response.json({ unsubscribed: true });
}

export function GET(request: NextRequest) {
  const url = new URL("/unsubscribe", request.nextUrl.origin);
  url.search = request.nextUrl.search;
  return Response.redirect(url, 303);
}
