import { DayClouds } from "@/components/landing/art/day-clouds";
import { IconSprite } from "@/components/landing/art/icon-sprite";
import { Moon } from "@/components/landing/art/moon";
import { Stars } from "@/components/landing/art/stars";
import { AppSnow, HeroSnow } from "@/components/landing/snow";
import { appNavData } from "@/lib/app-nav";
import { requireUser } from "@/lib/dal";
import { AppSidebar } from "./app-sidebar";
import { CityScene } from "./city-scene";

// The signed-in app: a winter night in the city (moon, stars, falling snow, and a lamp-lit snowy
// promenade with a skyline along the bottom; a day sky with sun and clouds in light mode) behind a
// role-aware sidebar and the content column.
export async function AppShell({ children }: { children: React.ReactNode }) {
  const user = await requireUser();
  const nav = await appNavData(user);
  return (
    <>
      <IconSprite />
      <div className="auth-page app-page">
        <div className="aurora" aria-hidden="true" />
        <Stars />
        <Moon />
        <div className="day-sun" aria-hidden="true" />
        <DayClouds />
        <HeroSnow />
        <AppSnow />
        <CityScene />
        <AppSidebar nav={nav} />
        <main className="app-main">{children}</main>
      </div>
    </>
  );
}
