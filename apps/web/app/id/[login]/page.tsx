import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { SkyShell } from "@/components/site/sky-shell";
import { registrationsAreOpen } from "@/lib/content";
import { getSession } from "@/lib/dal";
import { siteUrl } from "@/lib/email";
import { getIdCard, idCardImagePath } from "@/lib/id-card";

// A participant's public Mergio ID card. Sharing this page shows the card as the link preview
// (LinkedIn, X, WhatsApp), so people can announce that they are taking part.

type Props = { params: Promise<{ login: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { login } = await params;
  const card = await getIdCard(login);
  if (!card) return { title: "Mergio ID card" };
  const title = `${card.name} is taking part in Mergio`;
  const description =
    "A free, month-long open-source program for students. Contributions run 1 February – 1 March 2027.";
  // The link preview uses the wide version (1200×630), the size LinkedIn and X expect.
  const image = {
    url: `${siteUrl()}${idCardImagePath(card.login, card.version)}&variant=og`,
    width: 1200,
    height: 630,
    alt: `${card.name}'s Mergio ID card`,
  };
  return {
    title: `${card.name} — Mergio ID card`,
    description,
    openGraph: {
      title,
      description,
      url: `${siteUrl()}/id/${card.login}`,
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

export default async function IdCardPage({ params }: Props) {
  const { login } = await params;
  const [card, session] = await Promise.all([getIdCard(login), getSession()]);
  if (!card) notFound();
  const isOwner =
    session?.user.githubLogin?.toLowerCase() === card.login.toLowerCase();

  return (
    <SkyShell wide>
      <section className="auth-card panel mx-auto max-w-3xl">
        <div className="grid items-center gap-8 sm:grid-cols-[minmax(0,280px)_minmax(0,1fr)]">
          {/* eslint-disable-next-line @next/next/no-img-element -- generated PNG, already 800×1240 */}
          <img
            src={idCardImagePath(card.login, card.version)}
            alt={`${card.name}'s Mergio ID card`}
            width={800}
            height={1240}
            className="mx-auto h-auto w-full max-w-[280px] drop-shadow-2xl"
          />
          <div>
            <h1>{card.name} is taking part in Mergio</h1>
            <p className="auth-lead">
              Mergio is a free, month-long open-source program for students.{" "}
              {registrationsAreOpen()
                ? "Registrations are open, and the"
                : "Registrations open on 12 December; the"}{" "}
              contribution month runs from 1 February to 1 March 2027.
            </p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link className="btn btn-primary" href="/register">
                Join Mergio
              </Link>
              <Link
                className="btn btn-ghost"
                href={`/leaderboard/users/${card.login}`}
              >
                See {card.name.split(" ")[0]}&apos;s profile
              </Link>
              {isOwner && (
                <Link className="btn btn-ghost" href="/card-photo">
                  Change card photo
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>
    </SkyShell>
  );
}
