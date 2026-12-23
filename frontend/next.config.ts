import type { NextConfig } from "next";
import withPWAInit from "@ducanh2912/next-pwa";

const withPWA = withPWAInit({
  dest: "public",
  register: true,
  disable: process.env.NODE_ENV === "development",
  // CMS pages and metadata must always come from the server after an admin edit.
  cacheStartUrl: false,
  cacheOnFrontEndNav: false,
  aggressiveFrontEndNavCaching: false,
  reloadOnOnline: true,
  extendDefaultRuntimeCaching: true,
  workboxOptions: {
    skipWaiting: true,
    disableDevLogs: true,
    cleanupOutdatedCaches: true,
    runtimeCaching: [
      {
        urlPattern: ({ url, sameOrigin }: { url: URL; sameOrigin: boolean }) => sameOrigin && url.pathname === "/api/browser-state",
        handler: "NetworkOnly",
      },
      {
        urlPattern: ({ request, sameOrigin }: { request: Request; sameOrigin: boolean }) =>
          sameOrigin &&
          (request.mode === "navigate" || request.headers.get("RSC") === "1"),
        handler: "NetworkOnly",
        options: { cacheName: "cms-live-pages" },
      },
    ],
  },
});

const nextConfig: NextConfig = {
  /* config options here */
  reactCompiler:true,
  output:"standalone",
  turbopack: {},
  typescript:{
    ignoreBuildErrors:true
  },
   experimental: {
    serverActions: {
      bodySizeLimit: "160mb",
    },
  },
  images: {
    unoptimized: true,
  },
  async headers() {
    const noCacheHeaders = [
      { key: "Cache-Control", value: "no-store, no-cache, must-revalidate, max-age=0, s-maxage=0" },
      { key: "CDN-Cache-Control", value: "no-store" },
      { key: "Vercel-CDN-Cache-Control", value: "no-store" },
    ];
    return [
      { source: "/", headers: noCacheHeaders },
      { source: "/(login|register)", headers: noCacheHeaders },
      { source: "/home/:path*", headers: noCacheHeaders },
      {
        source: "/download/:path*",
        headers: [
          ...noCacheHeaders,
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        source: "/collection/:path*",
        headers: [
          ...noCacheHeaders,
          { key: "Permissions-Policy", value: "display-capture=()" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'" },
        ],
      },
    ];
  },
  
};

export default withPWA(nextConfig);
