import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OgImageResponse } from '@daoyuan/sharing/og';
import { createOgHandler } from './og';

const ImageResponse = class extends Response {
  constructor() { super('png'); }
} as unknown as OgImageResponse;

function get(query: string, readShare: Parameters<typeof createOgHandler>[0]['readShare'] = async () => null) {
  return createOgHandler({ ImageResponse, logo: 'data:,', readShare })(new Request(`https://example.test/api/og?${query}`));
}

describe('the image route of a deployment without the OG Worker', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_FONT_ORIGIN', 'https://fonts.example');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new Uint8Array([0]))));
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('keeps an image of a character or an expired share for the edge to revalidate', async () => {
    for (const response of [await get('name=林若悠&version=v51'), await get('share=expired1')]) {
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('image/png');
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=0, must-revalidate');
      expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('public, s-maxage=3600');
    }
  });

  it('answers a character its version does not have with an uncached 404', async () => {
    const response = await get('name=不存在的角色&version=v51');

    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
  });

  it.each([
    ['name=林若悠&version=latest', 'invalid_version'],
    // What a client that copies the page's markup without decoding it asks for.
    ['name=林若悠&amp;version=v51', 'missing_version'],
  ])('refuses %s and records only why', async (query, reason) => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const response = await get(query);

    expect(response.status).toBe(400);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(warnings.mock.calls.map(([line]) => JSON.parse(String(line)) as unknown)).toEqual([
      { app: 'wiki', event: 'share_og_rejected', failureId: expect.any(String), operation: 'render_share_og', reason },
    ]);
  });

  it('answers a failed read with an uncached 500 that names its record', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const response = await get('share=broken123', () => Promise.reject(new Error('store unavailable')));

    expect(response.status).toBe(500);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({
      event: 'wiki_share_og_failure',
      failureId: response.headers.get('X-DaoYuan-Failure-Id'),
    });
  });
});
