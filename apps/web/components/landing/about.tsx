import { about, accountLink, type Viewer } from "@/lib/content";
import { SnowLedge } from "./art/snow-ledge";
import { Icon } from "./icon";
import { SectionHead } from "./section-head";
import { LaptopArt } from "./art/badge-art";
import { IdBadge } from "./id-badge";

// One frosted card with the key numbers and the ways to join.
export function About({ viewer }: { viewer: Viewer }) {
  const account = accountLink(viewer);
  return (
    <section className="section" id="about">
      <IdBadge
        side="right"
        art={<LaptopArt />}
        title={["Code in", "the open"]}
        sub="Learn by building real projects"
        foot="About Mergio"
        label="Code in the open: learn by building real projects."
      />
      <div className="aurora soft bright" aria-hidden="true" />
      <div className="wrap">
        <SectionHead
          eyebrow="About Mergio"
          icon="flake"
          title="A month of open source,"
          accent="for everyone."
          center
        >
          Students, maintainers and mentors from every college. Free to join.
        </SectionHead>
        <div className="about-card panel reveal">
          <SnowLedge id="about" />
          <ul className="about-stats">
            {about.stats.map((stat) => (
              <li key={stat.value}>
                <Icon name={stat.icon} size={22} />
                <b>{stat.value}</b>
                <span>{stat.label}</span>
              </li>
            ))}
          </ul>
          <nav className="about-join" aria-label="Get involved">
            {about.roles.map((role) => (
              <a
                key={role.who}
                className="join-item"
                href={role.account ? account.href : role.href}
              >
                <span className="tile-icon">
                  <Icon name={role.icon} size={18} />
                </span>
                <span className="join-text">
                  <small>{role.who}</small>
                  {role.account ? account.label : role.cta}
                </span>
                <span className="join-arrow" aria-hidden="true">
                  →
                </span>
              </a>
            ))}
          </nav>
        </div>
      </div>
    </section>
  );
}
