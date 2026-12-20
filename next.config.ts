import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_PRIVATE_MEDIA: process.env.GROOVE_PRIVATE_MEDIA === "true" ? "true" : "false" },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
          {
            key: "Content-Security-Policy",
            value: "base-uri 'self'; object-src 'none'; frame-ancestors 'self'",
          },
        ],
      },
    ];
  },
  devIndicators: false,
  allowedDevOrigins: process.env.NEXT_PUBLIC_APP_URL
    ? [new URL(process.env.NEXT_PUBLIC_APP_URL).hostname]
    : [],
  // Media is streamed through /api/cdn/files/* proxy — no remote image domains needed.
  // Allow large audio uploads (the app caps at 150MB in the route handler).
  experimental: {
    serverActions: {
      bodySizeLimit: "150mb",
    },
  },
  // Keep ffmpeg-static external so its binary path resolves correctly
  serverExternalPackages: ["ffmpeg-static"],
};

export default nextConfig;
