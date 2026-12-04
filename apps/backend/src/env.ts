import { createPrivateKey } from "node:crypto";
function intEnv(
  name: string,
  fallback: number,
  { min, max }: { min: number; max?: number },
): number {
  const raw = process.env[name];
  if (raw === undefined) return fallback;

  const value = Number(raw);
  if (
    raw.trim() === "" ||
    !Number.isSafeInteger(value) ||
    value < min ||
    (max !== undefined && value > max)
  ) {
    const range =
      max === undefined ? `at least ${min}` : `between ${min} and ${max}`;
    throw new Error(`${name} must be an integer ${range}`);
  }

  return value;
}
export const env = {
  port: intEnv("PORT", 4000, { min: 1, max: 65535 }),
  corsOrigin: (process.env.CORS_ORIGIN ?? "http://localhost:3001")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean),
  isProduction: process.env.NODE_ENV === "production",
  // The GitHub sync worker runs in the API process unless this is "false" (e.g. to run it as its
  // own process with `pnpm --filter backend worker`).
  runWorker: process.env.RUN_WORKER !== "false",
  workerConcurrency: intEnv("WORKER_CONCURRENCY", 4, { min: 1 }),
  github: {
    appId: process.env.GITHUB_APP_ID ?? "",
    // The PEM key; "\n" escapes are allowed so it fits on one line in .env files.
    privateKey: (process.env.GITHUB_APP_PRIVATE_KEY ?? "").replace(
      /\\n/g,
      "\n",
    ),
  },
};

let keyValid: boolean | null = null;

/**
 * The App ID is set and the private key is a real PEM key. A common mistake is pasting the key's
 * SHA256 fingerprint from GitHub's settings page; that counts as not configured, so jobs wait
 * instead of burning their retries.
 */
export const githubAppConfigured = () => {
  if (!env.github.appId || !env.github.privateKey) return false;
  if (keyValid === null) {
    try {
      createPrivateKey(env.github.privateKey);
      keyValid = true;
    } catch {
      keyValid = false;
      console.error(
        "GITHUB_APP_PRIVATE_KEY isn't a valid PEM private key (is it the fingerprint?).",
      );
    }
  }
  return keyValid;
};
