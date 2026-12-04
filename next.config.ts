import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    agentUpgrade: false,
  },
  turbopack: {
    root: __dirname,
  },
};

export default nextConfig;


