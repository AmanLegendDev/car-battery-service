import type { NextConfig } from "next";
import { resolve } from "node:path";

const projectRoot = resolve(process.cwd());
const bunnyCdnHostname =
  process.env.NEXT_PUBLIC_BUNNY_CDN_HOSTNAME ||
  "mobile-car-services-media-au.b-cdn.net";

const nextConfig: NextConfig = {
  turbopack: { root: projectRoot },
  outputFileTracingRoot: projectRoot,
  images: {
    unoptimized: true,
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com", pathname: "/**" },
      {
        protocol: "https",
        hostname: bunnyCdnHostname,
        pathname: "/mobile-car-services-media-au/car-battery-service/**",
      },
    ],
  },
};

export default nextConfig;
