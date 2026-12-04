import { accountLink, heroHighlights, links, registrationsAreOpen, type Viewer } from "@/lib/content";
import { DayClouds } from "./art/day-clouds";
import { HeroTrees } from "./art/hero-trees";
import { Horizon } from "./art/horizon";
import { Moon } from "./art/moon";
import { Stars } from "./art/stars";
import { WinterScene } from "./art/winter-scene";
import { WordmarkBeanie } from "./art/wordmark-beanie";
import { CoderArt } from "./art/badge-art";
import { IdBadge } from "./id-badge";
import { Icon } from "./icon";
import { HeroSnow } from "./snow";
import { GdgLogo } from "./gdg-logo";

const comingSoon = {
  side: "left",
  trigger: "load",
  title: ["Coming", "soon"],
  sub: "Registrations open Dec 12",
  foot: "Winter edition",
  label: "Mergio, winter edition: coming soon. Registrations open on 12 December.",
} as const satisfies Omit<React.ComponentProps<typeof IdBadge>, "layout" | "art">;

export function Hero({ viewer }: { viewer: Viewer }) {
  const account = accountLink(viewer);
  const registrationsOpen = registrationsAreOpen();
  return (
    <section className="hero">
      <div className="aurora" aria-hidden="true" />
      <Stars />
      <div className="day-sun" aria-hidden="true" />
      <DayClouds />
      <Moon />
      <Horizon />
      <HeroTrees />
      <HeroSnow />
      <WinterScene />
      {!registrationsOpen && <IdBadge layout="side" art={<CoderArt uid="side" />} {...comingSoon} />}

      <div className="wrap hero-inner">
        {/* Phones and tablets: the badge takes the pill's place (it says the same thing). */}
        {!registrationsOpen && <IdBadge layout="inline" art={<CoderArt uid="inline" />} {...comingSoon} />}
        <span className={`pill${registrationsOpen ? "" : " pill-has-badge"}`}>
          <b>Winter edition</b>
          {registrationsOpen ? "Registrations are open" : "Registrations open Dec 12"}
        </span>
        <GdgLogo className="presents-logo" />
        <p className="presents">presents</p>
        <h1 className="wordmark">
          <span className="sr-only">Mergio</span>
          <span className="wordmark-word" aria-hidden="true">
            Mergi
            {/* The "o": a ring like the other letters, with the mascot's face (from the logo) inside. */}
            <span className="wordmark-o">
              <WordmarkBeanie />
            </span>
          </span>
        </h1>
        <p className="tagline">
          Contribute to open source <span>this winter.</span>
        </p>
        <p className="lead">
          A month-long open-source program for students everywhere. Build,
          learn, and climb the leaderboard with every merged pull request.
        </p>
        <div className="hero-cta">
          <a className="btn btn-primary" href={account.href}>
            <Icon name={account.icon} size={18} />
            {account.long}
          </a>
          <a className="btn btn-ghost" href={links.projects}>
            Browse projects
          </a>
        </div>
        <div className="hero-meta">
          {heroHighlights.map((item) => (
            <span key={item}>
              <Icon name="check" size={16} />
              {item}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
