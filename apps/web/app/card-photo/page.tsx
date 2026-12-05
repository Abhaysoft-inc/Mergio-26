import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@repo/db";
import { SkyShell } from "@/components/site/sky-shell";
import { requireUser } from "@/lib/dal";
import { getIdCard, idCardImagePath } from "@/lib/id-card";
import { getTeamCard, teamCardImagePath } from "@/lib/team-card";
import { PhotoEditor } from "./photo-editor";

export const metadata: Metadata = {
  title: "Card photo — Mergio",
  robots: { index: false, follow: false },
};

const MODE_TEXT = {
  photo: "Your cards show the photo you uploaded.",
  initials: "Your cards show your initials.",
  github:
    "Your cards show your GitHub profile picture. No GitHub photo? GitHub shows a pattern instead: upload a real one here.",
} as const;

export default async function CardPhotoPage() {
  const user = await requireUser("/card-photo");
  const login = user.githubLogin;
  const [photo, idCard, teamCard] = await Promise.all([
    prisma.cardPhoto.findUnique({
      where: { userId: user.id },
      select: { initials: true, data: true },
    }),
    login ? getIdCard(login) : null,
    login ? getTeamCard(login) : null,
  ]);
  const mode = photo?.initials ? "initials" : photo?.data ? "photo" : "github";
  const cards = [
    teamCard && {
      label: "Organizing team card",
      href: `/team/${teamCard.login}`,
      src: teamCardImagePath(teamCard.login, teamCard.version),
    },
    idCard && {
      label: "Participant ID card",
      href: `/id/${idCard.login}`,
      src: idCardImagePath(idCard.login, idCard.version),
    },
  ].filter((card): card is { label: string; href: string; src: string } =>
    Boolean(card),
  );

  return (
    <SkyShell wide>
      <section className="auth-card panel mx-auto max-w-3xl">
        <h1>Your card photo</h1>
        <p className="auth-lead">
          This photo appears on your Mergio ID cards. {MODE_TEXT[mode]}
        </p>
        <p className="m-0 mt-2 text-sm text-(color:--dim)">
          Any JPEG, PNG or WebP photo up to 15 MB works: it&apos;s cropped to a
          square and saved under 150 KB.
        </p>
        <PhotoEditor mode={mode} />

        {cards.length > 0 ? (
          <div className="mt-10 grid gap-6 sm:grid-cols-2">
            {cards.map((card) => (
              <Link
                key={card.href}
                href={card.href}
                className="block text-center"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- generated PNG, already 800×1240 */}
                <img
                  src={card.src}
                  alt={card.label}
                  width={800}
                  height={1240}
                  className="mx-auto h-auto w-full max-w-[240px] drop-shadow-xl"
                />
                <span className="mt-2 block text-sm text-(color:--muted)">
                  {card.label}
                </span>
              </Link>
            ))}
          </div>
        ) : (
          <p className="mt-8 text-sm text-(color:--dim)">
            You don&apos;t have a card yet: it appears once your registration is
            approved, or when you join the organizing team with a code.
          </p>
        )}
      </section>
    </SkyShell>
  );
}
