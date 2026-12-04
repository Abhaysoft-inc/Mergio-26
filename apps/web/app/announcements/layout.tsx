import Link from "next/link";
import { AppShell } from "@/components/app/app-shell";
import { SkyShell } from "@/components/site/sky-shell";
import { getSession } from "@/lib/dal";

export default async function AnnouncementsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  // Signed-in users stay inside the app shell; visitors get the public sky layout.
  if (session) return <AppShell>{children}</AppShell>;
  const link =
    "rounded-full px-2 py-1.5 sm:px-3 text-(color:--muted) transition-colors hover:text-(color:--text)";
  return (
    <SkyShell
      wide
      nav={
        <nav
          aria-label="Announcements"
          className="flex items-center gap-0.5 text-sm font-medium sm:gap-1"
        >
          <Link href="/projects" className={link}>
            Projects
          </Link>
          <Link href="/leaderboard" className={link}>
            Leaderboard
          </Link>
          <Link href="/announcements" className={link}>
            Announcements
          </Link>
          <Link href="/register" className={link}>
            Register
          </Link>
        </nav>
      }
    >
      {children}
    </SkyShell>
  );
}
