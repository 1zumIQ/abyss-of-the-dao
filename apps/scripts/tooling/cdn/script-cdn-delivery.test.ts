// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';
import {
  assertCloudflarePurgeSucceeded,
  createCloudflarePurgePrefix,
  verifyPublishedLatestPackage,
} from './script-cdn-delivery';

const expectedFile = {
  relativePath: 'daoyuan-applause.min.js',
  bytes: Buffer.from('current bundle'),
  contentType: 'application/javascript; charset=utf-8',
};

describe('createCloudflarePurgePrefix', () => {
  it('uses the Cloudflare host/path prefix format without a URI scheme', () => {
    expect(createCloudflarePurgePrefix(
      'https://cdn.daoyuan.mayuworld.com',
      'prod',
    )).toBe('cdn.daoyuan.mayuworld.com/scripts/prod/latest/');
  });

  it('preserves non-default ports and rejects non-HTTP asset origins', () => {
    expect(createCloudflarePurgePrefix('https://cdn.example.com:8443', 'preview'))
      .toBe('cdn.example.com:8443/scripts/preview/latest/');
    expect(() => createCloudflarePurgePrefix('file:///tmp/assets', 'prod'))
      .toThrow('Cloudflare purge requires an HTTP asset origin');
  });
});

describe('verifyPublishedLatestPackage', () => {
  it('accepts the published bytes with an equivalent revalidating cache policy', async () => {
    const fetchAsset = vi.fn(async () => new Response(expectedFile.bytes, {
      status: 200,
      headers: {
        'Cache-Control': 's-maxage=86400, PUBLIC, must-revalidate, max-age="0"',
        'Content-Type': 'application/javascript; charset=UTF-8',
      },
    }));

    await verifyPublishedLatestPackage({
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      channel: 'prod',
      files: [expectedFile],
      fetchAsset,
      retryDelaysMs: [0],
    });

    expect(fetchAsset).toHaveBeenCalledWith(
      'https://cdn.daoyuan.mayuworld.com/scripts/prod/latest/daoyuan-applause.min.js',
    );
  });

  it('rejects a CDN policy that revives the four-hour browser cache', async () => {
    const fetchAsset = vi.fn(async () => new Response(expectedFile.bytes, {
      status: 200,
      headers: {
        'Cache-Control': 'public, max-age=14400, s-maxage=300',
        'Content-Type': expectedFile.contentType,
      },
    }));

    const verification = verifyPublishedLatestPackage({
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      channel: 'prod',
      files: [expectedFile],
      fetchAsset,
      retryDelaysMs: [0],
    });

    await expect(verification).rejects.toThrow(
      'Published scripts/prod/latest failed public verification after 1 attempts',
    );
  });

  it('retries bounded propagation lag and still verifies exact public bytes', async () => {
    const wait = vi.fn(async () => undefined);
    const fetchAsset = vi.fn()
      .mockResolvedValueOnce(new Response('stale bundle', {
        status: 200,
        headers: {
          'Cache-Control': 'public, max-age=0, must-revalidate, s-maxage=86400',
          'Content-Type': expectedFile.contentType,
        },
      }))
      .mockResolvedValueOnce(new Response(expectedFile.bytes, {
        status: 200,
        headers: {
          'Cache-Control': 'public, max-age=0, must-revalidate, s-maxage=86400',
          'Content-Type': expectedFile.contentType,
        },
      }));

    await verifyPublishedLatestPackage({
      assetOrigin: 'https://cdn.daoyuan.mayuworld.com',
      channel: 'prod',
      files: [expectedFile],
      fetchAsset,
      retryDelaysMs: [0, 25],
      wait,
    });

    expect(fetchAsset).toHaveBeenCalledTimes(2);
    expect(wait).toHaveBeenCalledWith(25);
  });
});

describe('assertCloudflarePurgeSucceeded', () => {
  const answer = (body: string, status = 200, statusText = 'OK') => (
    assertCloudflarePurgeSucceeded(new Response(body, { status, statusText }))
  );

  it('accepts only a decoded successful Cloudflare response', async () => {
    await expect(answer(JSON.stringify({ success: true, errors: [], result: { id: 'zone' } }))).resolves.toBeUndefined();
  });

  it('rejects a failed result or status with every Cloudflare reason', async () => {
    const rejected = JSON.stringify({
      success: false, errors: [{ code: 1000, message: 'purge rejected' }, { message: 'try later' }],
    });
    await expect(answer(rejected)).rejects.toThrow('Cloudflare purge failed: 200 OK (1000: purge rejected; try later)');
    await expect(answer(JSON.stringify({ success: true, errors: [] }), 502, 'Bad Gateway'))
      .rejects.toThrow('Cloudflare purge failed: 502 Bad Gateway');
  });

  it.each(['{', '{"errors":[]}'])('rejects an answer without an API envelope: %s', async (body) => {
    await expect(answer(body, 503, 'Service Unavailable')).rejects.toMatchObject({
      message: 'Cloudflare purge failed: 503 Service Unavailable',
      cause: new Error('Cloudflare purge returned no API envelope'),
    });
  });
});
