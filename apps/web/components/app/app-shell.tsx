import { DayClouds } from "@/components/landing/art/day-clouds";
import { IconSprite } from "@/components/landing/art/icon-sprite";
import { Stars } from "@/components/landing/art/stars";
import { HeroSnow } from "@/components/landing/snow";
import { appNavData } from "@/lib/app-nav";
import { requireUser } from "@/lib/dal";
import { AppSidebar } from "./app-sidebar";

// The signed-in app: the winter night sky (stars, aurora, falling snow; a day sky in light mode)
// behind a role-aware sidebar and a top-aligned, full-width content column.
export async function AppShell({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const nav = await appNavData(user);
  return (
    <>
      <IconSprite />
      <div className="auth-page app-page">
        <div className="aurora" aria-hidden="true" />
        <Stars />
        <div className="day-sun" aria-hidden="true" />
        <DayClouds />
        <HeroSnow />
        <AppSidebar nav={nav} />
        <main className="app-main">{children}</main>
      </div>
    </>
  );
}
