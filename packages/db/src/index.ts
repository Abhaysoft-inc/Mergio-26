import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client";

// Reuse one client across Next.js hot reloads in dev to avoid exhausting connections,
// but replace a stale cached client if `prisma generate` added delegates after startup.
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

const REQUIRED_DELEGATES = [
  "notification",
  "notificationPreference",
  "emailOutbox",
  "announcement",
  "projectFollow",
] as const;

function hasCurrentDelegates(client: PrismaClient | undefined): client is PrismaClient {
  if (!client) return false;
  const record = client as unknown as Record<string, unknown>;
  return REQUIRED_DELEGATES.every((name) => record[name] != null);
}

function createPrismaClient() {
  const adapter = new PrismaPg({ connectionString: process.env.DATABASE_URL });
  return new PrismaClient({ adapter });
}

const cachedPrisma = hasCurrentDelegates(globalForPrisma.prisma)
  ? globalForPrisma.prisma
  : undefined;

if (globalForPrisma.prisma && !cachedPrisma) {
  void globalForPrisma.prisma.$disconnect().catch(() => {});
}

export const prisma = cachedPrisma ?? createPrismaClient();

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;

export * from "./generated/prisma/client";
