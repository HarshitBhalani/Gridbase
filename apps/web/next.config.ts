import type { NextConfig } from 'next';

const securityHeaders = [
  // Other sites cannot show Gridbase in a frame and trick people into clicking.
  {
    key: 'Content-Security-Policy',
    value: "frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'same-origin' },
  // The camera reads barcodes, and only after the person has allowed it.
  { key: 'Permissions-Policy', value: 'camera=(self), geolocation=(), microphone=()' },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  turbopack: {
    rules: {
      '*.css': { loaders: ['@tailwindcss/turbopack'], as: '*.css' },
    },
  },
  // The answers of Claude can take longer than the 30 seconds that Next.js waits by default.
  experimental: { proxyTimeout: 120_000 },
  // The API sets its own.
  async headers() {
    return [{ source: '/((?!api/).*)', headers: securityHeaders }];
  },
};

export default nextConfig;
