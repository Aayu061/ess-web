import path from 'node:path';
import type { NextConfig } from 'next';
import { LEGACY_REDIRECTS } from './src/lib/legacy-redirects';
import { SELL_CLOSED_REDIRECTS, SELL_PAGE_OPEN, SHOP_CLOSED_REDIRECTS, SHOP_OPEN } from './src/lib/shop-mode';

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // Next logs each server action call with its arguments in development; admin actions carry
  // emails and customer details, which are never logged.
  logging: { serverFunctions: false },
  turbopack: {
    // web/ has its own lockfile inside the ESS repo; build from here.
    root: path.join(__dirname),
    rules: {
      '*.css': {
        loaders: ['@tailwindcss/turbopack'],
        as: '*.css',
      },
    },
  },
  images: {
    // Product photos are still hosted externally (to be replaced with ESS's own photos in Stage D).
    remotePatterns: [
      { protocol: 'https', hostname: 'images.unsplash.com' },
      // Photos uploaded from the admin (S10): only the product-photo bucket of a Supabase project.
      { protocol: 'https', hostname: '*.supabase.co', pathname: '/storage/v1/object/public/ess-product-photos/**' },
    ],
    // Hero photos are served at 70; product photos at the default 75.
    qualities: [70, 75],
  },
  // The admin photo picker lists public/images/products at request time; public/ is not part of a
  // server function by default, so the folder is traced into that one route.
  outputFileTracingIncludes: {
    '/api/admin/photos': ['./public/images/products/**/*'],
  },
  // Old site page addresses → new pages (permanent), so saved links keep working. While the AC shop is closed
  // (src/lib/shop-mode.ts), AC product pages and the AC enquiry list go to /shop (temporary), before any page or
  // the proxy runs, so no product is read or shown. While the "Sell on ESS" page is off, /sell goes to /contact.
  async redirects() {
    return [...(SHOP_OPEN ? [] : SHOP_CLOSED_REDIRECTS), ...(SELL_PAGE_OPEN ? [] : SELL_CLOSED_REDIRECTS), ...LEGACY_REDIRECTS];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      {
        // Customer account pages hold one person's data: never stored by the browser or any shared cache, so Back
        // after signing out on a shared computer does not show the last page again.
        source: '/account',
        headers: [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }],
      },
      {
        // The seller invite link carries a one-time token in its address: never sent on as a referrer, never stored.
        source: '/seller/:path*',
        headers: [
          { key: 'Cache-Control', value: 'private, no-store, max-age=0' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
        ],
      },
      {
        source: '/account/:path*',
        headers: [{ key: 'Cache-Control', value: 'private, no-store, max-age=0' }],
      },
    ];
  },
};

export default nextConfig;
