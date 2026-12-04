import Link from "next/link";
import type { ReactNode } from "react";
import { Icon, type IconName } from "@/components/landing/icon";
import { SleepyAnimal, type SleepyAnimalName } from "./sleepy-animals";

// Shared building blocks for the signed-in pages, so every page has the same hierarchy:
// a page header, section cards with a title row, stat tiles, list rows, empty states, notices.

/** Small uppercase label used for section titles and stat labels. */
export const labelClass =
  "app-label font-mono text-[12px] font-medium tracking-[.14em] text-(color:--muted) uppercase";

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
  back,
  meta,
}: {
  eyebrow?: ReactNode;
  title: ReactNode;
  description?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
  meta?: ReactNode;
}) {
  return (
    // A div, not <header>: landing.css styles every <header> as the fixed landing nav.
    <div className="mb-7">
      {back && (
        <Link
          href={back.href}
          className="mb-4 inline-flex items-center gap-1.5 text-sm text-(color:--muted) hover:text-(color:--text)"
        >
          <span aria-hidden="true">←</span> {back.label}
        </Link>
      )}
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          {eyebrow && (
            <p className="app-eyebrow mb-2 font-mono text-xs tracking-[.14em] text-(color:--ice) uppercase">
              {eyebrow}
            </p>
          )}
          <h1 className="m-0 text-[28px] leading-tight font-semibold tracking-tight break-words sm:text-[34px]">
            {title}
          </h1>
          {description && (
            <p className="mt-2 mb-0 max-w-2xl text-(color:--muted)">
              {description}
            </p>
          )}
          {meta && <div className="mt-3">{meta}</div>}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
    </div>
  );
}

export function Section({
  title,
  icon,
  action,
  children,
  className = "",
  flush,
}: {
  title?: ReactNode;
  icon?: IconName;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  /** No inner padding below the title row (for lists that run edge to edge). */
  flush?: boolean;
}) {
  return (
    <section className={`panel app-section ${className}`}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 pt-5 pb-4">
          {title && (
            <h2 className={`m-0 flex items-center gap-2 ${labelClass}`}>
              {icon && <Icon name={icon} size={14} />}
              {title}
            </h2>
          )}
          {action}
        </div>
      )}
      <div
        className={flush ? "" : `px-6 pb-6${title || action ? "" : " pt-6"}`}
      >
        {children}
      </div>
    </section>
  );
}

/** A list inside a Section: rows separated by hairlines. */
export function List({ children }: { children: ReactNode }) {
  return <ul className="app-list m-0 list-none p-0">{children}</ul>;
}

export function StatTile({
  icon,
  label,
  value,
  detail,
  tone,
  children,
}: {
  icon?: IconName;
  label: string;
  value?: ReactNode;
  detail?: ReactNode;
  tone?: "gold" | "ice";
  children?: ReactNode;
}) {
  return (
    <div className={`panel app-stat${tone ? ` app-stat-${tone}` : ""}`}>
      <p className={`m-0 flex items-center gap-2 ${labelClass}`}>
        {icon && <Icon name={icon} size={14} />} {label}
      </p>
      {value !== undefined && (
        <p className="mt-3 mb-0 text-[30px] leading-none font-semibold tabular-nums">
          {value}
        </p>
      )}
      {children}
      {detail && (
        <p className="mt-2 mb-0 text-xs text-(color:--dim)">{detail}</p>
      )}
    </div>
  );
}

/** Nothing to show yet: a sleepy winter animal, a short title, and an optional next step. */
export function EmptyState({
  animal = "bear",
  title,
  children,
  action,
  compact,
}: {
  animal?: SleepyAnimalName;
  title: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div
      className={`flex flex-col items-center text-center ${compact ? "px-4 pt-2 pb-6" : "px-4 py-10"}`}
    >
      <div className={compact ? "mb-2" : "mb-4"}>
        <SleepyAnimal animal={animal} size={compact ? 130 : 190} />
      </div>
      <p className={`m-0 font-semibold ${compact ? "" : "text-lg"}`}>{title}</p>
      {children && (
        <p className="mx-auto mt-1.5 mb-0 max-w-md text-sm text-(color:--muted)">
          {children}
        </p>
      )}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

const NOTICE_TONES = {
  success: "border-(color:--green)/45 text-(color:--green)",
  warning: "border-(color:--gold)/50 text-(color:--gold)",
  error: "border-[#E5484D]/50 text-[#E5484D]",
  info: "border-(color:--panel-border-strong) text-(color:--ice)",
} as const;

/** A one-off message at the top of a page (saved, sent, needs attention). */
export function Notice({
  tone = "info",
  title,
  children,
  className = "",
}: {
  tone?: keyof typeof NOTICE_TONES;
  title?: ReactNode;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === "error" || tone === "warning" ? "alert" : "status"}
      className={`panel mb-4 flex gap-3 border px-5 py-3.5 text-sm ${NOTICE_TONES[tone]} ${className}`}
    >
      <span className="mt-0.5 flex-none">
        <Icon
          name={
            tone === "success" ? "check" : tone === "info" ? "flake" : "help"
          }
          size={16}
        />
      </span>
      <div className="min-w-0 text-(color:--text)">
        {title && <p className="m-0 font-semibold">{title}</p>}
        {children && (
          <div
            className={`${title ? "mt-1 " : ""}text-(color:--muted) [&_p]:m-0`}
          >
            {children}
          </div>
        )}
      </div>
    </div>
  );
}
