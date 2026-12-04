import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@repo/db", "@repo/email", "@repo/scoring"],
  serverExternalPackages: ["pg", "ioredis"],
  typescript: {
    ignoreBuildErrors: true,
  },
};

export default nextConfig;
