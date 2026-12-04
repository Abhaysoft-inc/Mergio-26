import type { CSSProperties } from "react";
import { stageState, timeline } from "@/lib/content";
import { Icon } from "./icon";
import { SectionHead } from "./section-head";
import { CalendarArt } from "./art/badge-art";
import { IdBadge } from "./id-badge";

// Snow drifting over the top edge of each stage card.
function SnowCap() {
  return (
    <svg
      className="tl-cap"
      viewBox="0 0 100 10"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path d="M0 0H100V5C96 5 95 9 90 9C85 9 84 6 78 6C72 6 71 10 64 10C57 10 56 6 50 6C44 6 43 9 37 9C31 9 30 5 24 5C18 5 17 8 11 8C6 8 4 6 0 6Z" />
    </svg>
  );
}

// A frozen trail of six stages: hexagonal ice-crystal nodes joined by a trail (aurora-lit where
// done, flowing dashes from the current stage to the next), each above a snow-capped card.
// Each stage's state (done, active, upcoming) follows its dates in content.ts, so the trail moves
// on by itself. Cards cascade in when the list is revealed. Each card shows its `when` date.
export function Timeline() {
  const now = new Date();
  const states = timeline.map((stage) => stageState(stage, now));
  const firstActive = states.indexOf("active");

  return (
    <section className="section" id="timeline">
      <IdBadge
        side="left"
        art={<CalendarArt />}
        title={["One month,", "all in"]}
        sub="Code all winter long"
        foot="Timeline"
        label="One month, all in: code all winter long."
      />
      <div className="aurora soft alt" aria-hidden="true" />
      <div className="wrap">
        <SectionHead
          eyebrow="Timeline"
          icon="calendar"
          title="How the program"
          accent="runs."
          center
        >
          Six stages, one winter.
        </SectionHead>
        <ol
          className="tl reveal"
          style={{ "--n": timeline.length } as CSSProperties}
        >
          {timeline.map((stage, i) => {
            const state = states[i];
            return (
              <li
                key={stage.title}
                className={`tl-step ${state}`}
                aria-current={i === firstActive ? "step" : undefined}
                style={{ "--i": i } as CSSProperties}
              >
                <span className="tl-node" aria-hidden="true">
                  <span className="tl-hex">
                    <Icon
                      name={state === "done" ? "check" : stage.icon}
                      size={22}
                    />
                  </span>
                </span>
                <div className="tl-card">
                  <SnowCap />
                  <span className="tl-when">
                    Stage {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3>{stage.title}</h3>
                  <p>{stage.body}</p>
                  <span className="tl-date set">
                    <Icon name="calendar" size={12} />
                    {stage.when}
                  </span>
                  {state === "active" && <span className="tl-now">Now</span>}
                </div>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
