import { NextResponse, type NextRequest } from "next/server";
import { siteUrl } from "@/lib/email";
import { findInvitationByToken, INVITE_COOKIE } from "@/lib/invitations";

// The link in a maintainer invitation email. It remembers the invitation in a cookie (it has to
// survive the GitHub sign-in round trip) and opens registration with the maintainer role picked.
// An unknown or revoked link still leads to registration, just without the invitation.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const invitation = await findInvitationByToken(token);
  const response = NextResponse.redirect(`${siteUrl()}/register?role=maintainer`);
  if (invitation) {
    response.cookies.set(INVITE_COOKIE, token, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 30 * 24 * 60 * 60,
    });
  }
  return response;
}
