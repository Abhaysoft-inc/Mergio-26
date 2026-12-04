import "server-only";
import { cache } from "react";
import { prisma } from "@repo/db";

/** The season the program is running now (the newest active one), once per request. */
export const activeSeason = cache(async () =>
  prisma.season.findFirst({ where: { isActive: true }, orderBy: { createdAt: "desc" } }),
);
