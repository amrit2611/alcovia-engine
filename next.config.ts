import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page here shows live data, so Next's cached-page features stay off.
  cacheComponents: false,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
