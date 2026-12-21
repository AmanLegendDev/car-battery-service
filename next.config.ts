
import type { NextConfig } from "next";
import { resolve } from "node:path";

const projectRoot = resolve(process.cwd());

const nextConfig: NextConfig = {
  // Explicit project root for Turbopack.
  turbopack: {
    root: projectRoot,
  },

  // Keep production file tracing inside this project.
  outputFileTracingRoot: projectRoot,

  // Inline Tailwind CSS in the HTML so the first paint is not blocked
  // by a separate stylesheet request (PageSpeed: render-blocking requests).
  experimental: {
    inlineCss: true,
  },

  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: "https",
        hostname: "res.cloudinary.com",
        pathname: "/**",
      },
      {
        protocol: "https",
        hostname: "mobile-car-services-media-au.b-cdn.net",
        pathname: "/mobile-car-services-media-au/car-battery-service/**",
      },
    ],
  },
};

export default nextConfig;
