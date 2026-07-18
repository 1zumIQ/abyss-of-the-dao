import 'server-only';

export const WORKSHOP_API_NO_STORE_HEADERS = Object.freeze({
  'Cache-Control': 'private, no-store',
  'Vercel-CDN-Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
} satisfies Readonly<Record<string, string>>);
