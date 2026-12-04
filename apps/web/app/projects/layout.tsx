import Link from "next/link";
import { AppShell } from "@/components/app/app-shell";
import { SkyShell } from "@/components/site/sky-shell";
import { getSession } from "@/lib/dal";

// Public project pages share the winter sky with the account pages but, unlike them, are indexable.
export default async function ProjectsLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  // Signed-in people stay inside the app (sidebar and all); everyone else gets the public sky page.
  if (session) return <AppShell>{children}</AppShell>;
  return (
    <SkyShell
      wide
      nav={
        <nav
          aria-label="Projects"
          className="flex items-center gap-0.5 text-sm font-medium sm:gap-1"
        >
          <Link
            href="/projects"
            className="rounded-full px-2 py-1.5 sm:px-3 text-(color:--muted) transition-colors hover:text-(color:--text)"
          >
            Projects
          </Link>
          <Link
            href="/leaderboard"
            className="rounded-full px-2 py-1.5 sm:px-3 text-(color:--muted) transition-colors hover:text-(color:--text)"
          >
            Leaderboard
          </Link>
          <Link
            href="/announcements"
            className="rounded-full px-2 py-1.5 sm:px-3 text-(color:--muted) transition-colors hover:text-(color:--text)"
          >
            Announcements
          </Link>
          <Link
            href="/register"
            className="rounded-full px-2 py-1.5 sm:px-3 text-(color:--muted) transition-colors hover:text-(color:--text)"
          >
            Register
          </Link>
        </nav>
      }
    >
      {children}
    </SkyShell>
  );
}
