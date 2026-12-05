import Link from "next/link";
import { Section } from "@/components/app/ui";
import { getTeamCard, teamCardImagePath } from "@/lib/team-card";

// For members of the organizing team: their black-and-gold team card, with a link to the public
// page (download and share are there).
export async function TeamCardPanel({ login }: { login: string | null }) {
  const card = login ? await getTeamCard(login) : null;
  if (!card) return null;
  const image = teamCardImagePath(card.login, card.version);

  return (
    <Section title="Organizing team card" icon="award" className="mb-4">
      <div className="grid items-center gap-6 sm:grid-cols-[220px_minmax(0,1fr)] md:grid-cols-[260px_minmax(0,1fr)]">
        <Link
          href={`/team/${card.login}`}
          className="mx-auto block w-full max-w-[260px] drop-shadow-xl"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- generated PNG, already 800×1240 */}
          <img
            src={image}
            alt="Your Mergio organizing team card"
            width={800}
            height={1240}
            className="block h-auto w-full"
          />
        </Link>
        <div>
          <p className="m-0 text-(color:--muted)">
            You&apos;re on the Mergio organizing team as{" "}
            <strong className="text-[#E0B43A]">{card.title}</strong>. Your
            card&apos;s page is public proof of it: share the link, or download
            the card.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <a
              className="btn btn-primary btn-sm"
              href={`${image}&download=1`}
              download
            >
              Download
            </a>
            <Link className="btn btn-ghost btn-sm" href={`/team/${card.login}`}>
              Open &amp; share
            </Link>
            <Link className="btn btn-ghost btn-sm" href="/card-photo">
              Change photo
            </Link>
          </div>
        </div>
      </div>
    </Section>
  );
}
