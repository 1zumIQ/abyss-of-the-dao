import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import { REGIONAL_AVAILABILITY_HEADER } from './regional-availability';

const routeSchema = z.enum(['applause', 'opening-presets', 'workshop-configurations']);
type Route = z.infer<typeof routeSchema>;
/**
 * The channel an Applause host creates for one embed. Applause's own messages
 * and this denial both carry it back; the inline script below restates it.
 */
export const applauseChannelIdSchema = z.string().regex(/^[a-z0-9_-]{16,128}$/iu);
const dataSchema = z.object({
  source: z.literal('daoyuan-embed-unavailable'),
  type: z.literal('region-unavailable'),
  route: routeSchema,
  channelId: applauseChannelIdSchema.optional(),
}).refine((message) => message.route !== 'applause' || message.channelId !== undefined, {
  path: ['channelId'], message: 'Applause requires a channel ID',
});
const codec = createSingleVersionEnvelopeCodec({
  schemaVersion: 1,
  dataSchema,
});

export function decodeEmbedRegionUnavailableMessage(value: unknown) {
  const decoded = codec.safeDecode(value);
  return decoded.success ? decoded.data.data : null;
}

// One static script for every route. Only the fixed route enum appears in the document.
const script = `if (window.parent && window.parent !== window) {
  const route = document.documentElement.dataset.route;
  const data = {source: 'daoyuan-embed-unavailable', type: 'region-unavailable', route};
  if (route === 'applause') data.channelId = new URLSearchParams(location.hash.slice(1)).get('channel');
  if (route !== 'applause' || /^[a-z0-9_-]{16,128}$/i.test(data.channelId || '')) {
    window.parent.postMessage({schemaVersion: 1, data}, '*');
  }
}`;
const scriptSrcHash = 'sha256-HUjqqqfpA8LAKQkXstugdAX+Jp5UIKJs6t2kM+B0uRs=';

export function renderEmbedRegionUnavailableHtml(route: Route) {
  const html = `<!doctype html><html lang="en" data-route="${routeSchema.parse(route)}"><meta charset="utf-8"><title>Unavailable on this network</title><body><script>${script}</script></body></html>`;
  return { html, scriptSrcHash };
}

/** Whether Cloudflare places the request in the region these embeds are withheld from. */
export function isEmbedRegionRestricted(request: Request): boolean {
  const country = (request as Request & { cf?: { country?: unknown } }).cf?.country;
  return typeof country === 'string' && country.toUpperCase() === 'CN';
}

/** The denial each Worker answers for its own restricted embeds; it tells the host why the frame is empty. */
export function embedRegionUnavailableResponse(request: Request, route: Route): Response {
  const { html, scriptSrcHash } = renderEmbedRegionUnavailableHtml(route);
  return new Response(request.method === 'HEAD' ? null : html, {
    status: 403,
    headers: {
      'Cache-Control': 'no-store',
      'Cloudflare-CDN-Cache-Control': 'no-store',
      Vary: 'CF-IPCountry',
      [REGIONAL_AVAILABILITY_HEADER]: 'restricted',
      'X-Content-Type-Options': 'nosniff',
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': `default-src 'none'; script-src '${scriptSrcHash}'; frame-ancestors * tauri://localhost`,
    },
  });
}
