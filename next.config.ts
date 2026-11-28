import type { NextConfig } from "next";

const isProd = process.env.NODE_ENV === "production";

const nextConfig: NextConfig = {
  // Lets the Playwright server run beside a developer's own `next dev` (separate build dir, no lock clash).
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Receipt PDFs read their logo / font files from disk at runtime (src/server/receipts/assets): ship them with every API route
  // (receipt downloads, the customer portal and the gateway webhook that eagerly renders a receipt).
  outputFileTracingIncludes: {
    "/api/**": ["./src/server/receipts/assets/**"],
  },
  // Baseline response hardening (production only, so local visual-QA framing keeps working).
  // A Content-Security-Policy is NOT set: Next's inline bootstrap scripts need a nonce-based policy, which is
  // a hosting-time decision (see docs/WEEK_1_EXIT_REPORT.md, known limitations).
  async headers() {
    if (!isProd) return [];
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
        ],
      },
    ];
  },
};

export default nextConfig;
