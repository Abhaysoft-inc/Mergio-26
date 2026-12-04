import type { Metadata } from "next";
import Link from "next/link";
import { SkyShell } from "@/components/site/sky-shell";
import { validUnsubscribe } from "@/lib/email-preferences";
import { UnsubscribeForm } from "./unsubscribe-form";

export const metadata: Metadata = {
  title: "Unsubscribe — Mergio",
  robots: { index: false, follow: false },
};

// The footer link of announcements and invitations. It asks for a click instead of unsubscribing
// on load, because mail scanners open links on their own.
export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ email?: string; token?: string }>;
}) {
  const { email = "", token = "" } = await searchParams;
  const valid = validUnsubscribe(email, token);

  return (
    <SkyShell>
      <section className="auth-card panel">
        <h1>Unsubscribe</h1>
        {valid ? (
          <>
            <p className="auth-lead">
              Stop Mergio announcements and invitations to <b>{email}</b>? Emails about your own
              account and project (such as review decisions) will still arrive.
            </p>
            <UnsubscribeForm email={email} token={token} />
          </>
        ) : (
          <p className="auth-lead">
            This unsubscribe link isn&apos;t valid. Use the link at the bottom of a Mergio email, or{" "}
            <Link href="/profile" className="font-semibold text-(color:--ice) hover:underline">
              change your email preferences on your profile
            </Link>
            .
          </p>
        )}
      </section>
    </SkyShell>
  );
}
