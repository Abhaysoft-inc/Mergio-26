import Link from "next/link";
import { prisma } from "@repo/db";
import { DayClouds } from "@/components/landing/art/day-clouds";
import { IconSprite } from "@/components/landing/art/icon-sprite";
import { Moon } from "@/components/landing/art/moon";
import { Stars } from "@/components/landing/art/stars";
import { WinterScene } from "@/components/landing/art/winter-scene";
import { HeroSnow } from "@/components/landing/snow";
import { ThemeToggle } from "@/components/landing/theme-toggle";
import { BrandLogo } from "@/components/site/brand-logo";
import { NotificationBell } from "@/components/notifications/notification-bell";
import { getSession } from "@/lib/dal";
import { getUnreadNotificationCount } from "@/lib/notifications-service";

// The landing hero's winter sky (night in dark mode, day in light mode) around an inner page:
// the account pages and the project pages both sit in it, so they feel like part of the site.
// `wide` lets list pages use the full content width instead of centring a single card.
export async function SkyShell({
  children,
  wide,
  nav,
}: {
  children: React.ReactNode;
  wide?: boolean;
  nav?: React.ReactNode;
}) {
  const session = await getSession();
  const unreadCount = session
    ? await getUnreadNotificationCount(session.user.id, prisma)
    : 0;

  return (
    <>
      <IconSprite />
      <div className="auth-page">
        <div className="aurora" aria-hidden="true" />
        <Stars />
        <div className="day-sun" aria-hidden="true" />
        <DayClouds />
        <Moon />
        <HeroSnow />
        <WinterScene />
        <div className="wrap auth-top">
          <Link className="brand" href="/" aria-label="Mergio home">
            <BrandLogo height={32} eager />
            {/* Mark only on small phones, so the nav links fit beside it. */}
            <span className="max-[420px]:sr-only">Mergio</span>
          </Link>
          <div className="flex items-center gap-2 sm:gap-3">
            {nav}
            {session && <NotificationBell initialUnreadCount={unreadCount} />}
            <ThemeToggle />
          </div>
        </div>
        <main className={`wrap auth-main${wide ? " auth-main-wide" : ""}`}>{children}</main>
      </div>
    </>
  );
}
