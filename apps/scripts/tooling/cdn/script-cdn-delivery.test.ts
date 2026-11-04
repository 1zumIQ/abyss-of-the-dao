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
  it('accepts only a decoded successful Cloudflare response', () => {
    expect(() => assertCloudflarePurgeSucceeded({
      ok: true,
      status: 200,
      statusText: 'OK',
      body: JSON.stringify({ success: true, errors: [], result: { id: 'zone' } }),
    })).not.toThrow();
  });

  it('rejects HTTP-success responses whose Cloudflare result failed', () => {
    expect(() => assertCloudflarePurgeSucceeded({
      ok: true,
      status: 200,
      statusText: 'OK',
      body: JSON.stringify({
        success: false,
        errors: [{ code: 1000, message: 'purge rejected' }],
      }),
    })).toThrow('Cloudflare purge failed: 200 OK (1000: purge rejected)');
  });

  it('rejects malformed third-party JSON at the boundary', () => {
    expect(() => assertCloudflarePurgeSucceeded({
      ok: true,
      status: 200,
      statusText: 'OK',
      body: '{',
    })).toThrow('Cloudflare purge failed: 200 OK');
  });
});
