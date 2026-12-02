import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

const routeSchema = z.enum(['applause', 'opening-presets', 'workshop-configurations']);
type Route = z.infer<typeof routeSchema>;
const dataSchema = z.object({
  source: z.literal('daoyuan-embed-unavailable'),
  type: z.literal('region-unavailable'),
  route: routeSchema,
  channelId: z.string().regex(/^[a-z0-9_-]{16,128}$/iu).optional(),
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
  const html = `<!doctype html><html lang="en" data-route="${routeSchema.parse(route)}"><meta charset="utf-8"><title>Region unavailable</title><body><script>${script}</script></body></html>`;
  return { html, scriptSrcHash };
}
