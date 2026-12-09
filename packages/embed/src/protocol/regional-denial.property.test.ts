// @vitest-environment jsdom
import fc from 'fast-check';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';

import {
  decodeEmbedRegionUnavailableMessage,
  renderEmbedRegionUnavailableHtml,
} from './regional-denial';

const ROUTES = ['applause', 'opening-presets', 'workshop-configurations'] as const;

// Channel text around the decoder's alphabet and its 16 and 128 length bounds.
const channelArb = fc.oneof(
  fc.integer({ min: 14, max: 130 }).chain((length) => fc.string({
    unit: fc.constantFrom('a', 'Z', '0', '_', '-'),
    minLength: length,
    maxLength: length,
  })),
  fc.string({ unit: fc.constantFrom('a', 'B', '9', '-', '_', '+', ' ', '%', '<', '.', 'é', '\u{1F600}'), maxLength: 40 }),
  fc.string({ maxLength: 20 }),
);
const hashArb = fc.oneof(
  channelArb.map((channel) => `#channel=${channel}`),
  channelArb.map((channel) => `#channel=${encodeURIComponent(channel)}`),
  channelArb.map((channel) => `#other=1&channel=${channel}&channel=x`),
  fc.constantFrom('', '#', '#channel', '#channel='),
);

/** Run the page's inline script and return what it posts to the parent, if anything. */
function posted(route: typeof ROUTES[number], hash: string): unknown[] {
  const { html } = renderEmbedRegionUnavailableHtml(route);
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const messages: unknown[] = [];
  const parent = { postMessage: (message: unknown) => messages.push(message) };
  runInNewContext(doc.scripts[0]!.textContent!, { window: { parent }, document: doc, URLSearchParams, location: { hash } });
  return messages;
}

describe('regional denial page', () => {
  it('posts a denial exactly when the host decoder accepts the one it would post', () => {
    fc.assert(
      fc.property(fc.constantFrom(...ROUTES), hashArb, (route, hash) => {
        const channel = new URLSearchParams(hash.slice(1)).get('channel');
        const candidate = {
          schemaVersion: 1,
          data: {
            source: 'daoyuan-embed-unavailable',
            type: 'region-unavailable',
            route,
            ...(route === 'applause' && channel !== null && { channelId: channel }),
          },
        };
        const messages = posted(route, hash);
        const decoded = decodeEmbedRegionUnavailableMessage(candidate);

        expect(messages).toHaveLength(decoded === null ? 0 : 1);
        if (decoded !== null) expect(decodeEmbedRegionUnavailableMessage(messages[0])).toEqual(decoded);
      }),
      { numRuns: 300, seed: 20261211 },
    );
  });
});
