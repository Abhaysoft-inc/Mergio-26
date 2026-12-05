import Link from "next/link";
import { Section } from "@/components/app/ui";
import { getIdCard, idCardImagePath, idCardPageUrl } from "@/lib/id-card";
import { CopyLinkButton } from "./copy-link-button";

// The participant's own Mergio ID card on the dashboard, with download and share links. Shown
// once a registration is approved (that is when the card exists).
export async function IdCardPanel({ login }: { login: string | null }) {
  const card = login ? await getIdCard(login) : null;
  if (!card) return null;

  const pageUrl = idCardPageUrl(card.login);
  const image = idCardImagePath(card.login, card.version);
  const shareText =
    "I'm taking part in Mergio, a month-long open-source program for students! #Mergio #OpenSource";
  const linkedIn = `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(pageUrl)}`;
  const x = `https://x.com/intent/post?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(pageUrl)}`;

  return (
    <Section title="Your Mergio ID card" icon="award" className="mb-4">
      <div className="grid items-center gap-6 sm:grid-cols-[220px_minmax(0,1fr)] md:grid-cols-[260px_minmax(0,1fr)]">
        <a
          href={pageUrl}
          className="mx-auto block w-full max-w-[260px] drop-shadow-xl"
        >
          {/* eslint-disable-next-line @next/next/no-img-element -- generated PNG, already 800×1240 */}
          <img
            src={image}
            alt="Your Mergio ID card"
            width={800}
            height={1240}
            className="block h-auto w-full"
          />
        </a>
        <div>
          <p className="m-0 text-(color:--muted)">
            Your participant ID is{" "}
            <span className="font-mono font-semibold text-(color:--ice)">
              #{card.number}
            </span>
            . Download your card and post it, or share your card&apos;s link: it
            shows the card as the preview on LinkedIn, X and WhatsApp.
          </p>
          <div className="mt-4 flex flex-wrap gap-2">
            <a
              className="btn btn-primary btn-sm"
              href={`${image}&download=1`}
              download
            >
              Download
            </a>
            <a
              className="btn btn-ghost btn-sm"
              href={linkedIn}
              target="_blank"
              rel="noopener noreferrer"
            >
              Share on LinkedIn
            </a>
            <a
              className="btn btn-ghost btn-sm"
              href={x}
              target="_blank"
              rel="noopener noreferrer"
            >
              Share on X
            </a>
            <CopyLinkButton url={pageUrl} />
            <Link className="btn btn-ghost btn-sm" href="/card-photo">
              Change photo
            </Link>
          </div>
        </div>
      </div>
    </Section>
  );
}
