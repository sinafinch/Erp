import type { NextConfig } from "next";

/**
 * Origins that may send Server Action (form) requests to this app.
 * In production put your real hostname(s) in ALLOWED_ORIGINS (comma separated).
 * The preview hostnames of the cloud workspace are allowed by default.
 */
const envOrigins = (process.env.ALLOWED_ORIGINS ?? "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const defaultOrigins = [
  "localhost:3000",
  "127.0.0.1:3000",
  "*.freebuff.site",
  "*.agent37.app",
];

const nextConfig: NextConfig = {
  // The embedded database (PGlite) and the Postgres client must stay outside the bundle.
  serverExternalPackages: ["@electric-sql/pglite", "postgres"],
  experimental: {
    serverActions: {
      allowedOrigins: [...envOrigins, ...defaultOrigins],
    },
  },
};

export default nextConfig;
