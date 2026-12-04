import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@repo/db", "@repo/email", "@repo/scoring"],
  serverExternalPackages: ["pg", "ioredis"],
  // The ID card image reads its fonts and logos from disk at request time (readFile), which
  // file tracing can't see on its own; without this they'd be missing from the deployed function.
  outputFileTracingIncludes: {
    "/api/v1/id-cards/*": ["./assets/id-card/**/*"],
  },
  typescript: {
    ignoreBuildErrors: true,
  },
};

export default nextConfig;
