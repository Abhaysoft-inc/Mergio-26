"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";
import { Icon } from "./icon";

/**
 * A lanyard ID badge hanging into the page. The hero's one swings in from the top left when the
 * page loads; each section's drops in from the section's top edge when it scrolls into view. Then
 * it overshoots, the strap bounces, it settles and sways in the breeze. People can grab it and fling
 * it. Physics is a small spring simulation written straight to transforms, so React never
 * re-renders while it moves. With reduced motion it simply hangs still.
 */
export function IdBadge({
  side,
  trigger = "scroll",
  art,
  title,
  sub,
  foot,
  label,
  layout = "side",
}: {
  side: "left" | "right";
  /** "load": swings in from the top left once the page loads (the hero). "scroll": drops in from
   * the top when its section scrolls into view. */
  trigger?: "load" | "scroll";
  art: ReactNode;
  /** Two short lines. */
  title: [string, string];
  sub: string;
  foot: string;
  /** What a screen reader hears. */
  label: string;
  /** "side": a portrait card hanging in the margin (wide screens). "inline": a compact landscape
   * card that takes its own place in the page flow (the hero on phones and tablets). */
  layout?: "side" | "inline";
}) {
  const anchorRef = useRef<HTMLDivElement>(null);
  const rigRef = useRef<HTMLDivElement>(null);
  const swingRef = useRef<HTMLDivElement>(null);
  const strapRef = useRef<HTMLDivElement>(null);
  const hangRef = useRef<HTMLDivElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const anchor = anchorRef.current;
    const rig = rigRef.current;
    const swing = swingRef.current;
    const strap = strapRef.current;
    const hang = hangRef.current;
    const card = cardRef.current;
    if (!anchor || !rig || !swing || !strap || !hang || !card) return;

    const strapLength = strap.offsetHeight;
    const render = (s: State) => {
      rig.style.transform = `translate3d(${s.x}px, ${s.y}px, 0)`;
      swing.style.transform = `rotate(${s.angle}deg)`;
      strap.style.transform = `scaleY(${s.stretch})`;
      hang.style.transform = `translateY(${(s.stretch - 1) * strapLength}px)`;
      card.style.transform = `rotate(${s.tilt}deg)`;
    };

    const rest: State = { x: 0, y: 0, vx: 0, vy: 0, angle: 0, w: 0, stretch: 1, vs: 0, tilt: 0, vt: 0 };
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      render(rest);
      rig.dataset.state = "idle";
      return;
    }

    // A section's badge drops from above, a little off to the outside so it swings in towards the
    // page. The hero's entrance is a CSS animation (landing.css, .badge-load), so it starts with the
    // first paint instead of waiting for this script; the simulation only takes over afterwards.
    const outward = side === "left" ? -1 : 1;
    const state: State = trigger === "load" ? { ...rest } : { ...rest, x: outward * 70, y: -480, angle: outward * -30 };
    render(state);

    let frame = 0;
    let last = 0;
    let landed = false;
    let drag: { pointerId: number; grabDistance: number; lastAngle: number; lastTime: number } | null = null;

    const pivot = () => {
      const box = rig.getBoundingClientRect();
      return { x: box.left + box.width / 2, y: box.top };
    };

    const step = (dt: number) => {
      // The pivot springs home (slightly underdamped, so it overshoots once).
      state.vx += (-46 * state.x - 10.5 * state.vx) * dt;
      state.vy += (-46 * state.y - 10.5 * state.vy) * dt;
      state.x += state.vx * dt;
      state.y += state.vy * dt;

      if (!drag) {
        // A pendulum with light damping. When the pivot accelerates, the badge lags behind it
        // (a positive angle swings the card to the left).
        const pivotPush = (-46 * state.x - 10.5 * state.vx) * 0.045;
        state.w += (-17 * Math.sin((state.angle * Math.PI) / 180) * 57.3 - 1.5 * state.w + pivotPush) * dt;
        state.angle += state.w * dt;
        // The strap is a spring: it stretches and bounces when the badge lands or is let go.
        state.vs += (-150 * (state.stretch - 1) - 7 * state.vs) * dt;
        state.stretch += state.vs * dt;
      }
      // The card lags behind the clip a little, like a real badge on a ring.
      const tiltTarget = Math.max(-14, Math.min(14, -state.w * 0.06));
      state.vt += (-90 * (state.tilt - tiltTarget) - 9 * state.vt) * dt;
      state.tilt += state.vt * dt;

      if (!landed && state.y > -30) {
        landed = true;
        state.vs += 3.2; // the drop yanks the strap
      }
    };

    const settled = () =>
      !drag &&
      Math.abs(state.x) < 0.3 &&
      Math.abs(state.y) < 0.3 &&
      Math.abs(state.angle) < 0.25 &&
      Math.abs(state.w) < 0.8 &&
      Math.abs(state.stretch - 1) < 0.002 &&
      Math.abs(state.tilt) < 0.2;

    const tick = (time: number) => {
      const elapsed = Math.min(0.05, (time - (last || time)) / 1000);
      last = time;
      const substeps = Math.max(1, Math.ceil(elapsed / (1 / 240)));
      for (let i = 0; i < substeps; i++) step(elapsed / substeps);
      render(state);
      if (settled()) {
        Object.assign(state, rest);
        render(state);
        rig.dataset.state = "idle";
        frame = 0;
        last = 0;
        return;
      }
      frame = requestAnimationFrame(tick);
    };
    const wake = () => {
      rig.dataset.state = "moving";
      if (!frame) frame = requestAnimationFrame(tick);
    };

    let observer: IntersectionObserver | null = null;
    if (trigger === "load") {
      // Hand over once the CSS entrance has played (it may already be over by now).
      const entrance = rig.getAnimations({ subtree: true });
      Promise.all(entrance.map((animation) => animation.finished)).then(
        () => {
          if (rig.dataset.state === "entering") rig.dataset.state = "idle";
        },
        () => {},
      );
    } else {
      // Drop once the section's top is a third of the way up the screen.
      observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          observer?.disconnect();
          wake();
        },
        { rootMargin: "0px 0px -35% 0px" },
      );
      observer.observe(anchor);
    }

    const onPointerDown = (event: PointerEvent) => {
      if (event.button !== 0) return;
      // On touch screens a drag would block scrolling, so a tap just sets it swinging.
      if (event.pointerType === "touch") {
        if (rig.dataset.state === "entering") return;
        const box = card.getBoundingClientRect();
        state.w += event.clientX < box.left + box.width / 2 ? -70 : 70;
        wake();
        return;
      }
      // Grabbed mid-entrance: jump to the end of it and let the simulation carry on.
      if (rig.dataset.state === "entering") {
        for (const animation of rig.getAnimations({ subtree: true })) animation.finish();
      }
      const p = pivot();
      drag = {
        pointerId: event.pointerId,
        grabDistance: Math.max(40, Math.hypot(event.clientX - p.x, event.clientY - p.y) / state.stretch),
        lastAngle: state.angle,
        lastTime: performance.now(),
      };
      card.setPointerCapture(event.pointerId);
      rig.dataset.dragging = "";
      wake();
    };
    const onPointerMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      const p = pivot();
      const dx = event.clientX - p.x;
      const dy = Math.max(10, event.clientY - p.y);
      const angle = Math.max(-70, Math.min(70, (-Math.atan2(dx, dy) * 180) / Math.PI));
      const now = performance.now();
      const dt = Math.max(0.008, (now - drag.lastTime) / 1000);
      state.w = state.w * 0.4 + ((angle - drag.lastAngle) / dt) * 0.6;
      state.angle = angle;
      state.stretch = Math.max(0.92, Math.min(1.28, Math.hypot(dx, dy) / drag.grabDistance));
      state.vs = 0;
      drag.lastAngle = angle;
      drag.lastTime = now;
    };
    const onPointerUp = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      drag = null;
      delete rig.dataset.dragging;
      state.w = Math.max(-420, Math.min(420, state.w));
      wake();
    };
    // A playful nudge when the pointer brushes past.
    const onPointerEnter = (event: PointerEvent) => {
      if (drag || event.pointerType !== "mouse") return;
      state.w += event.movementX >= 0 ? -40 : 40;
      wake();
    };

    card.addEventListener("pointerdown", onPointerDown);
    card.addEventListener("pointermove", onPointerMove);
    card.addEventListener("pointerup", onPointerUp);
    card.addEventListener("pointercancel", onPointerUp);
    card.addEventListener("pointerenter", onPointerEnter);
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
      card.removeEventListener("pointerdown", onPointerDown);
      card.removeEventListener("pointermove", onPointerMove);
      card.removeEventListener("pointerup", onPointerUp);
      card.removeEventListener("pointercancel", onPointerUp);
      card.removeEventListener("pointerenter", onPointerEnter);
    };
  }, [side, trigger, layout]);

  return (
    <div className={`badge-anchor badge-${side} badge-${trigger} badge-${layout}`} ref={anchorRef}>
      <div className="badge-rig" ref={rigRef} data-state={trigger === "load" ? "entering" : "waiting"}>
        <div className="badge-breeze">
          <div className="badge-swing" ref={swingRef}>
            <div className="badge-strap" ref={strapRef} aria-hidden="true">
              <span>MERGIO ❄ MERGIO ❄ MERGIO ❄ MERGIO ❄</span>
            </div>
            <div className="badge-hang" ref={hangRef}>
              <BadgeClip />
              <div className="badge-card" ref={cardRef} role="img" aria-label={label}>
                <span className="badge-slot" aria-hidden="true" />
                {layout === "inline" ? (
                  <div className="badge-row" aria-hidden="true">
                    <div className="badge-art">{art}</div>
                    <div className="badge-text">
                      <div className="badge-brand">
                        <span className="badge-brand-mark">
                          <Icon name="flake" size={10} />
                        </span>
                        mergio
                      </div>
                      <p className="badge-title">{title.join(" ")}</p>
                      <p className="badge-sub">{sub}</p>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="badge-brand" aria-hidden="true">
                      <span className="badge-brand-mark">
                        <Icon name="flake" size={12} />
                      </span>
                      mergio
                    </div>
                    <div className="badge-art" aria-hidden="true">
                      {art}
                    </div>
                    <p className="badge-title" aria-hidden="true">
                      {title[0]}
                      <br />
                      {title[1]}
                    </p>
                    <p className="badge-sub" aria-hidden="true">
                      {sub}
                    </p>
                  </>
                )}
                <div className="badge-foot" aria-hidden="true">
                  <span>{foot}</span>
                  <span className="badge-code" />
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

type State = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  w: number;
  stretch: number;
  vs: number;
  tilt: number;
  vt: number;
};

/** The lanyard's metal hardware: a D-ring, a swivel and a snap hook. */
function BadgeClip() {
  // Unique per badge: with two on a page, a shared id would point at the hidden one's gradient.
  const metal = `badge-metal-${useId().replace(/:/g, "")}`;
  return (
    <svg className="badge-clip" viewBox="0 0 48 92" width="48" height="92" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id={metal} x1="0" x2="1">
          <stop offset="0" stopColor="#2A2F38" />
          <stop offset=".45" stopColor="#6A7282" />
          <stop offset="1" stopColor="#1C2027" />
        </linearGradient>
      </defs>
      {/* D-ring the strap loops through */}
      <path d="M10 4 H38 L32 24 H16 Z" fill="none" stroke={`url(#${metal})`} strokeWidth="5" strokeLinejoin="round" />
      {/* swivel */}
      <rect x="19" y="24" width="10" height="12" rx="3" fill={`url(#${metal})`} />
      <rect x="16" y="35" width="16" height="5" rx="2.5" fill={`url(#${metal})`} />
      {/* snap hook */}
      <path
        d="M24 40 C 10 44 9 64 14 76 C 18 86 30 88 34 80 L 34 66"
        fill="none"
        stroke={`url(#${metal})`}
        strokeWidth="6"
        strokeLinecap="round"
      />
      <path d="M24 40 C 33 44 36 52 34 62" fill="none" stroke={`url(#${metal})`} strokeWidth="4.5" strokeLinecap="round" />
      <path d="M17 52 C 15 60 16 68 19 74" fill="none" stroke="rgba(255,255,255,.28)" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  );
}
