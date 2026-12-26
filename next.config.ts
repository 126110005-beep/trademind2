import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  poweredByHeader: false,
  // Written by `npm run data:history` before the build and read by the running server.
  outputFileTracingIncludes: {
    "/**": ["./.data/nse-history.json"],
    "/api/backtest": ["./.data/nse-archive.json"],
    "/api/automation/run": ["./.data/nse-archive.json"],
  },
  // The sandboxed live preview is served from another origin during development.
  allowedDevOrigins: ["*.e2b.app"],
  turbopack: {
    rules: {
      "*.css": { loaders: ["@tailwindcss/turbopack"], as: "*.css" },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
