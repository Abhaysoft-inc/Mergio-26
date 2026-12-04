"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { signOutAction } from "@/app/(auth)/actions";
import { Icon, type IconName } from "@/components/landing/icon";
import { ThemeToggle } from "@/components/landing/theme-toggle";
import { NotificationBell } from "@/components/notifications/notification-bell";
import type { AppNavData } from "@/lib/app-nav";
import { BrandLogo } from "@/components/site/brand-logo";

/** `match`: extra paths that count as this item (a project's two pages); `status`: a project's status dot. */
type Item = {
  href: string;
  label: string;
  icon: IconName;
  badge?: number;
  exact?: boolean;
  match?: string[];
  status?: string;
};
type Group = { title: string; items: Item[] };

const STATUS_DOT: Record<string, string> = {
  APPROVED: "bg-(color:--green)",
  DRAFT: "bg-(color:--dim)",
  SUBMITTED: "bg-(color:--ice)",
  UNDER_REVIEW: "bg-(color:--ice)",
  CHANGES_REQUESTED: "bg-(color:--gold)",
  REJECTED: "bg-[#E5484D]",
};

function groupsFor(nav: AppNavData): Group[] {
  const groups: Group[] = [
    {
      title: "",
      items: [
        { href: "/dashboard", label: "Overview", icon: "flake", exact: true },
      ],
    },
  ];
  if (nav.contributor)
    groups.push({
      title: "Contribute",
      items: [
        { href: "/dashboard/prs", label: "Pull requests", icon: "pr" },
        { href: "/dashboard/points", label: "Points", icon: "chart" },
      ],
    });
  if (nav.mentor)
    groups.push({
      title: "Mentor",
      items: [
        {
          href: "/dashboard/mentor",
          label: "Review queue",
          icon: "issue",
          badge: nav.queueCount,
        },
      ],
    });
  if (nav.maintainer)
    groups.push({
      title: "Maintain",
      items: [
        ...nav.projects.map((project) => ({
          href:
            project.status === "APPROVED"
              ? `/dashboard/projects/${project.slug}`
              : `/projects/${project.slug}/manage`,
          match: [
            `/dashboard/projects/${project.slug}`,
            `/projects/${project.slug}/manage`,
          ],
          label: project.name,
          icon: "repo" as const,
          status: project.status,
        })),
        { href: "/projects/new", label: "Submit a project", icon: "sprout" },
      ],
    });
  groups.push({
    title: "Explore",
    items: [
      { href: "/projects", label: "Projects", icon: "repo", exact: true },
      { href: "/leaderboard", label: "Leaderboard", icon: "trophy" },
      { href: "/announcements", label: "Announcements", icon: "megaphone" },
      {
        href: "/notifications",
        label: "Notifications",
        icon: "bell",
        badge: nav.unreadNotificationCount,
      },
    ],
  });
  return groups;
}

function isActive(pathname: string, item: Item) {
  const targets = item.match ?? [item.href];
  return targets.some((href) =>
    item.exact
      ? pathname === href
      : pathname === href || pathname.startsWith(`${href}/`),
  );
}

/**
 * The signed-in navigation: a sticky sidebar on desktop, a top bar with a drawer on phones.
 * Groups appear per role the person holds and stay the same on every page.
 */
export function AppSidebar({ nav }: { nav: AppNavData }) {
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState(false);
  // Close the drawer after navigating (adjusting state during render, not in an effect).
  const [openPath, setOpenPath] = useState(pathname);
  if (openPath !== pathname) {
    setOpenPath(pathname);
    setOpen(false);
  }

  const groups = groupsFor(nav);
  const initial = (nav.user.name || nav.user.login || "?")
    .slice(0, 1)
    .toUpperCase();

  return (
    <aside className="app-side" data-open={open || undefined}>
      <div className="app-side-top">
        <Link className="brand" href="/" aria-label="Mergio home">
          <BrandLogo height={32} eager />
          Mergio
        </Link>
        {nav.seasonName && (
          <span className="kicker hidden rounded-full border border-(color:--panel-border-strong) px-2.5 py-0.5 font-mono text-[11px] tracking-wider text-(color:--ice) uppercase lg:inline">
            {nav.seasonName}
          </span>
        )}
        <div className="ml-auto flex items-center gap-1.5">
          <NotificationBell
            initialUnreadCount={nav.unreadNotificationCount}
            placement="sidebar"
          />
          <button
            type="button"
            className="app-menu-btn"
            aria-expanded={open}
            aria-controls="app-nav"
            aria-label={open ? "Close menu" : "Open menu"}
            onClick={() => setOpen((value) => !value)}
          >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            aria-hidden="true"
          >
            {open ? (
              <path d="M6 6l12 12M18 6L6 18" />
            ) : (
              <path d="M4 7h16M4 12h16M4 17h16" />
            )}
          </svg>
        </button>
        </div>
      </div>

      <div className="app-side-body" id="app-nav">
        <nav aria-label="Account" className="flex flex-col gap-5">
          {groups.map((group) => (
            <div key={group.title || "home"}>
              {group.title && (
                <p className="kicker mb-1.5 px-3 font-mono text-[11px] font-medium tracking-[.14em] text-(color:--dim) uppercase">
                  {group.title}
                </p>
              )}
              <ul className="m-0 flex list-none flex-col gap-0.5 p-0">
                {group.items.map((item) => {
                  const active = isActive(pathname, item);
                  return (
                    <li key={item.href}>
                      <Link
                        href={item.href}
                        aria-current={active ? "page" : undefined}
                        className={`app-nav-link${active ? " is-active" : ""}`}
                      >
                        <Icon name={item.icon} size={16} />
                        <span className="min-w-0 flex-1 truncate">
                          {item.label}
                        </span>
                        {item.status && (
                          <span
                            title={item.status.replace("_", " ").toLowerCase()}
                            className={`size-2 flex-none rounded-full ${STATUS_DOT[item.status] ?? "bg-(color:--dim)"}`}
                          />
                        )}
                        {item.badge ? (
                          <span className="rounded-full bg-(color:--gold) px-1.5 font-mono text-[11px] leading-[18px] font-semibold text-[#1a1203]">
                            {item.badge}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="app-side-user">
          <Link
            href="/profile"
            aria-current={pathname === "/profile" ? "page" : undefined}
            className={`app-nav-link min-w-0 flex-1 py-2${pathname === "/profile" ? " is-active" : ""}`}
          >
            {nav.user.image ? (
              // eslint-disable-next-line @next/next/no-img-element -- remote GitHub avatar, no loader configured
              <img
                src={nav.user.image}
                alt=""
                width={30}
                height={30}
                className="size-[30px] flex-none rounded-full border border-(color:--border-strong)"
              />
            ) : (
              <span className="grid size-[30px] flex-none place-items-center rounded-full bg-(color:--surface-2) text-sm font-semibold">
                {initial}
              </span>
            )}
            <span className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-sm font-semibold text-(color:--text)">
                {nav.user.name}
              </span>
              {nav.user.login && (
                <span className="truncate font-mono text-[11px] text-(color:--dim)">
                  @{nav.user.login}
                </span>
              )}
            </span>
          </Link>
          <div className="flex items-center gap-1.5">
            <ThemeToggle />
            <form action={signOutAction}>
              <button
                type="submit"
                className="app-icon-btn"
                aria-label="Sign out"
                title="Sign out"
              >
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 17l5-5-5-5M15 12H4" />
                </svg>
              </button>
            </form>
          </div>
        </div>
      </div>
    </aside>
  );
}
