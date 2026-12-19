import type { NextConfig } from "next";

// The browser talks to Next.js only; /api and /media are proxied to Django.
// This keeps the refresh-token cookie first-party and avoids CORS in the browser.
const BACKEND_URL = process.env.BACKEND_URL ?? "http://127.0.0.1:8000";

const nextConfig: NextConfig = {
  // TripWise is an authenticated, client-rendered workspace: all data is
  // fetched in the browser with a short-lived JWT, so Cache Components is off.
  cacheComponents: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [
      { source: "/api/:path*", destination: `${BACKEND_URL}/api/:path*/` },
      { source: "/media/:path*", destination: `${BACKEND_URL}/media/:path*` },
    ];
  },
};

export default nextConfig;
