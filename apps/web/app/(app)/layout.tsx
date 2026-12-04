import type { Metadata } from "next";
import { AppShell } from "@/components/app/app-shell";

// Signed-in pages (dashboard, mentoring, projects, profile) share one app shell with a role-aware
// sidebar. They are for signed-in people and have no use in search results.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function AppLayout({ children }: { children: React.ReactNode }) {
  return <AppShell>{children}</AppShell>;
}
