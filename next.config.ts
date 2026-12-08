import type { NextConfig } from "next";

const BASE_CONTENT_SECURITY_POLICY =
  "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self' data: https:; connect-src 'self' https: wss:; object-src 'none'; base-uri 'self';";

const DEFAULT_CONTENT_SECURITY_POLICY = `${BASE_CONTENT_SECURITY_POLICY} frame-ancestors 'self';`;
const EMBED_CONTENT_SECURITY_POLICY = `${BASE_CONTENT_SECURITY_POLICY} frame-ancestors *;`;

const STANDARD_SECURITY_HEADERS = [
  {
    key: "X-Content-Type-Options",
    value: "nosniff",
  },
  {
    key: "Referrer-Policy",
    value: "strict-origin-when-cross-origin",
  },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), browsing-topics=()",
  },
];

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: STANDARD_SECURITY_HEADERS,
      },
      {
        // Restrict framing on app & API routes while leaving /embed and /embed/:path* 100% embeddable in external iframes
        source: "/((?!embed(?:/|$)).*)",
        headers: [
          {
            key: "X-Frame-Options",
            value: "SAMEORIGIN",
          },
          {
            key: "Content-Security-Policy",
            value: DEFAULT_CONTENT_SECURITY_POLICY,
          },
        ],
      },
      {
        // Allow external iframe embedding ONLY on /embed and /embed/:path*
        source: "/embed/:path*",
        headers: [
          {
            key: "Content-Security-Policy",
            value: EMBED_CONTENT_SECURITY_POLICY,
          },
        ],
      },
    ];
  },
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
