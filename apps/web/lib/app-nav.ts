import "server-only";
import { prisma } from "@repo/db";
import { staffProjectsOf } from "@repo/scoring/server";
import { cache } from "react";
import { getUserRegistrations } from "./dal";
import { getUnreadNotificationCount } from "./notifications-service";
import { activeSeason } from "./projects-server";

export type AppNavProject = { slug: string; name: string; status: string };

export type AppNavData = {
  user: { name: string; login: string | null; image: string | null };
  seasonName: string | null;
  contributor: boolean;
  /** Has a mentor registration or is staff on an approved project: gets the review queue. */
  mentor: boolean;
  /** Merged PRs on their approved projects still waiting for a level label. */
  queueCount: number;
  /** Unread in-app notifications shown in the sidebar bell and Notifications link. */
  unreadNotificationCount: number;
  maintainer: boolean;
  projects: AppNavProject[];
};

/**
 * What the signed-in app shell shows: one nav group per role the person holds, so the menu
 * stays the same on every page instead of changing with the page.
 */
export const appNavData = cache(
  async (user: {
    id: string;
    name: string;
    githubLogin?: string | null;
    image?: string | null;
  }): Promise<AppNavData> => {
    const [registrations, season, unreadNotificationCount] = await Promise.all([
      getUserRegistrations(user.id),
      activeSeason(),
      getUnreadNotificationCount(user.id, prisma),
    ]);
    const holds = (role: string, approvedOnly = false) =>
      registrations.some(
        (registration) =>
          registration.role === role &&
          (approvedOnly
            ? registration.status === "APPROVED"
            : registration.status !== "REJECTED"),
      );

    const [staffProjects, owned] = season
      ? await Promise.all([
          staffProjectsOf(user.id, season.id),
          prisma.project.findMany({
            where: { ownerId: user.id, seasonId: season.id },
            orderBy: { createdAt: "asc" },
            select: { slug: true, name: true, status: true },
          }),
        ])
      : [[], []];
    const reviewing = staffProjects.filter(
      (project) => project.status === "APPROVED",
    );
    const queueCount =
      season && reviewing.length > 0
        ? await prisma.pullRequest.count({
            where: {
              seasonId: season.id,
              scoreStatus: "AWAITING_LABEL",
              repo: {
                projectId: { in: reviewing.map((project) => project.id) },
              },
            },
          })
        : 0;

    return {
      user: {
        name: user.name,
        login: user.githubLogin ?? null,
        image: user.image ?? null,
      },
      seasonName: season?.name ?? null,
      contributor: holds("CONTRIBUTOR", true),
      mentor: holds("MENTOR") || reviewing.length > 0,
      queueCount,
      unreadNotificationCount,
      maintainer: holds("MAINTAINER") || owned.length > 0,
      projects: owned,
    };
  },
);
