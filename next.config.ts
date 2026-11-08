import type { NextConfig } from "next";
import path from "path";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  experimental: { serverActions: { bodySizeLimit: "4mb" } },
  ...(process.env.VERCEL
    ? {}
    : { outputFileTracingRoot: path.join(__dirname) }),
};

export default nextConfig;
