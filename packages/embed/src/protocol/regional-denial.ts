import { createSingleVersionEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const DAOYUAN_EMBED_UNAVAILABLE_SOURCE = 'daoyuan-embed-unavailable';
export const DAOYUAN_EMBED_UNAVAILABLE_SCHEMA_VERSION = 1;

const routeSchema = z.enum(['applause', 'opening-presets', 'workshop-configurations', 'wiki-detail']);
type Route = z.infer<typeof routeSchema>;
const dataSchema = z.object({
  source: z.literal(DAOYUAN_EMBED_UNAVAILABLE_SOURCE),
  type: z.literal('region-unavailable'),
  route: routeSchema,
  channelId: z.string().regex(/^[a-z0-9_-]{16,128}$/iu).optional(),
}).refine((message) => message.route !== 'applause' || message.channelId !== undefined, {
  path: ['channelId'], message: 'Applause requires a channel ID',
});
const codec = createSingleVersionEnvelopeCodec({
  schemaVersion: DAOYUAN_EMBED_UNAVAILABLE_SCHEMA_VERSION,
  dataSchema,
});

export function createEmbedRegionUnavailableMessage(route: Route, channelId?: string) {
  return dataSchema.parse({
    source: DAOYUAN_EMBED_UNAVAILABLE_SOURCE,
    type: 'region-unavailable',
    route,
    ...(channelId !== undefined && { channelId }),
  });
}

export function encodeEmbedRegionUnavailableMessage(message: z.infer<typeof dataSchema>) {
  return codec.encode(message);
}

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

export function renderEmbedRegionUnavailableHtml(options:
  | { route: 'applause'; includeHashChannel?: true }
  | { route: Exclude<Route, 'applause'>; includeHashChannel?: false }
) {
  const route = routeSchema.parse(options.route);
  const html = `<!doctype html><html lang="en" data-route="${route}"><meta charset="utf-8"><title>Region unavailable</title><body><script>${script}</script></body></html>`;
  return { html, scriptSrcHash };
}
