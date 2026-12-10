import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    return {
      // `beforeFiles` runs before the static files in /public, so these URLs now serve the
      // white-on-red icons from app/api/icon/[name]/route.tsx instead of the old PNG/ICO files.
      // (The files in /public are left in place; to go back, just remove these five lines.)
      beforeFiles: [
        { source: "/icon-192.png",          destination: "/api/icon/192" },
        { source: "/icon-512.png",          destination: "/api/icon/512" },
        { source: "/icon-maskable-512.png", destination: "/api/icon/maskable" },
        { source: "/apple-touch-icon.png",  destination: "/api/icon/apple" },
        { source: "/favicon.ico",           destination: "/api/icon/48" },
      ],
    };
  },
};

export default nextConfig;
