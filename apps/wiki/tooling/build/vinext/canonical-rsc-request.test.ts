// @vitest-environment node

import { describe, expect, it } from 'vitest';

import {
  canonicalizePrewarmableRscRequestHeaders,
  createRscRequestUrl,
} from '../../../node_modules/vinext/dist/server/app-rsc-cache-busting.js';

function createNavigationHeaders() {
  return new Headers({
    Accept: 'text/x-component',
    RSC: '1',
    'Next-Router-Prefetch': '1',
    'Next-Router-Segment-Prefetch': '1',
    'Next-Router-State-Tree': encodeURIComponent(JSON.stringify(['v53', {}])),
    'Next-Url': '/v53',
    'X-Vinext-RSC-State-Fingerprint': 'visible-route-state',
    'X-Vinext-Client-Reuse-Manifest': 'visible-client-elements',
  });
}

describe('vinext canonical RSC requests', () => {
  it('shares a complete navigation URL without carrying the visible route state', async () => {
    const headers = createNavigationHeaders();

    expect(canonicalizePrewarmableRscRequestHeaders(headers)).toBe(true);

    expect(Object.fromEntries(headers)).toEqual({
      accept: 'text/x-component',
      rsc: '1',
    });
    expect(await createRscRequestUrl('/v53/lore?q=%E6%9C%9F#directory', headers))
      .toBe('/v53/lore?q=%E6%9C%9F&_rsc');
  });

  it.each([
    ['X-Vinext-Interception-Context', '/v53'],
    ['X-Vinext-Interception-Id', 'interception:modal-target'],
    ['X-Vinext-Mounted-Slots', 'slot:modal:/(route-modal)'],
    ['X-Vinext-RSC-Render-Mode', 'prefetch-loading-shell'],
  ])('preserves contextual headers and URL identity for %s', async (name, value) => {
    const headers = createNavigationHeaders();
    headers.set(name, value);
    const originalHeaders = Object.fromEntries(headers);
    const contextualUrl = await createRscRequestUrl('/v53/lore', headers);

    expect(canonicalizePrewarmableRscRequestHeaders(headers)).toBe(false);

    expect(Object.fromEntries(headers)).toEqual(originalHeaders);
    expect(await createRscRequestUrl('/v53/lore', headers)).toBe(contextualUrl);
    expect(new URL(contextualUrl, 'https://wiki.example').searchParams.get('_rsc'))
      .not.toBe('');
  });
});
