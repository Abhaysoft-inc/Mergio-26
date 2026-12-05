import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CopyLinkButton } from "@/components/dashboard/copy-link-button";
import { SkyShell } from "@/components/site/sky-shell";
import { getSession } from "@/lib/dal";
import { siteUrl } from "@/lib/email";
import {
  getTeamCard,
  teamCardImagePath,
  teamCardPageUrl,
} from "@/lib/team-card";

// Public proof that someone is on the Mergio organizing team. Sharing this page shows the card as
// the link preview.

type Props = {
  params: Promise<{ login: string }>;
  searchParams: Promise<{ joined?: string }>;
};

const formatDate = (date: Date) =>
  date.toLocaleDateString("en-IN", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Kolkata",
  });

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { login } = await params;
  const card = await getTeamCard(login);
  if (!card) return { title: "Mergio organizing team" };
  const title = `${card.name} · ${card.title}, Mergio organizing team`;
  const description =
    "Verified member of the team organizing Mergio 2027, a free open-source program for students.";
  const image = {
    url: `${siteUrl()}${teamCardImagePath(card.login, card.version)}&variant=og`,
    width: 1200,
    height: 630,
    alt: `${card.name}'s Mergio organizing team card`,
  };
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      url: teamCardPageUrl(card.login),
      images: [image],
      type: "profile",
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [image.url],
    },
  };
}

export default async function TeamCardPage({ params, searchParams }: Props) {
  const [{ login }, { joined }] = await Promise.all([params, searchParams]);
  const [card, session] = await Promise.all([getTeamCard(login), getSession()]);
  if (!card) notFound();
  const isOwner =
    session?.user.githubLogin?.toLowerCase() === card.login.toLowerCase();

  const pageUrl = teamCardPageUrl(card.login);
  const image = teamCardImagePath(card.login, card.version);
  const shareText = `Proud to be on the organizing team of Mergio 2027 as ${card.title}! #Mergio #OpenSource`;

  return (
    <SkyShell wide>
      <section className="auth-card panel mx-auto max-w-3xl">
        {joined === "1" && (
          <p
            className="form-alert mb-6 border-(color:--green)! text-(color:--green)!"
            role="status"
          >
            Welcome to the team! Here&apos;s your Organizing Team card. Download
            it or share the link.
          </p>
        )}
        <div className="grid items-center gap-8 sm:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
          {/* eslint-disable-next-line @next/next/no-img-element -- generated PNG, already 800×1240 */}
          <img
            src={image}
            alt={`${card.name}'s Mergio organizing team card`}
            width={800}
            height={1240}
            className="mx-auto h-auto w-full max-w-[280px] drop-shadow-2xl"
          />
          <div>
            <p className="m-0 inline-flex items-center gap-2 rounded-full border border-[#F2C94C]/50 bg-[#F2C94C]/10 px-3 py-1 text-sm font-semibold text-[#E0B43A]">
              ✓ Verified organizing team member
            </p>
            <h1 className="mt-4">{card.name}</h1>
            <p className="auth-lead">
              <strong>{card.title}</strong>
              {card.team ? `, ${card.team} team` : ""}. Part of the team
              organizing <strong>Mergio 2027</strong>, a free, month-long
              open-source program for students by Google Developer Groups On
              Campus KNIT, since {formatDate(card.since)}.
            </p>
            <div className="mt-6 flex flex-wrap gap-2">
              <a
                className="btn btn-primary btn-sm"
                href={`${image}&download=1`}
                download
              >
                Download card
              </a>
              <a
                className="btn btn-ghost btn-sm"
                href={`https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(pageUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Share on LinkedIn
              </a>
              <a
                className="btn btn-ghost btn-sm"
                href={`https://x.com/intent/post?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(pageUrl)}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Share on X
              </a>
              <CopyLinkButton url={pageUrl} />
              {isOwner && (
                <Link className="btn btn-ghost btn-sm" href="/card-photo">
                  Change card photo
                </Link>
              )}
            </div>
            <p className="mt-6 text-sm text-(color:--dim)">
              Team ID #{card.number} ·{" "}
              <Link href="/" className="underline">
                mergio.in
              </Link>
            </p>
          </div>
        </div>
      </section>
    </SkyShell>
  );
}
