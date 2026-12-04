import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@repo/db";
import { SkyShell } from "@/components/site/sky-shell";
import { requireUser } from "@/lib/dal";
import { JoinTeamForm } from "./join-form";

export const metadata: Metadata = {
  title: "Join the organizing team — Mergio",
  robots: { index: false, follow: false },
};

export default async function JoinTeamPage() {
  const user = await requireUser("/team/join");
  const member = await prisma.teamMember.findUnique({
    where: { userId: user.id },
    select: { title: true },
  });

  return (
    <SkyShell>
      <section className="auth-card panel">
        <h1>Organizing team</h1>
        <p className="auth-lead">
          Helping run Mergio? Enter the code you got from the organizers to get
          your Organizing Team ID card: proof that you were part of the team
          behind Mergio 2027.
        </p>
        {member && (
          <p
            className="form-alert border-(color:--green)! text-(color:--green)!"
            role="status"
          >
            You&apos;re on the team as {member.title}.{" "}
            <Link
              href={`/team/${user.githubLogin}`}
              className="font-semibold underline"
            >
              Open your team card
            </Link>
            . A new code updates your role.
          </p>
        )}
        <JoinTeamForm />
      </section>
    </SkyShell>
  );
}
