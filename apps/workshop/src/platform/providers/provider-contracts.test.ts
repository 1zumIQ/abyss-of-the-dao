import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';

const providerMocks = vi.hoisted(() => ({
  connection: vi.fn(async () => undefined),
}));

vi.mock('next/server', () => ({
  connection: providerMocks.connection,
}));

import {
  createWorkshopProviderCacheHeaders,
} from './cloudflare/cache-headers';
import {
  waitForWorkshopPublicDirectoryRequest,
} from './cloudflare/public-directory-request';
import {
  readWorkshopProviderRequestId,
} from './cloudflare/request-identity';
import {
  fetchWorkshopRegistryObject,
} from './cloudflare/registry-fetch';
import {
  resolveWorkshopRuntimeEnvironment,
} from './cloudflare/runtime-environment';

describe('Workshop provider leaf contracts', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('emits only the Cloudflare CDN headers', () => {
    expect(createWorkshopProviderCacheHeaders('public, max-age=60', 'registry')).toEqual({
      'Cache-Tag': encodeCloudflareCacheTag('registry'),
      'Cloudflare-CDN-Cache-Control': 'public, max-age=60',
    });
    expect(createWorkshopProviderCacheHeaders(
      'public, max-age=60',
      ['registry', 'registry:package:mod:author.content'],
    )).toEqual({
      'Cache-Tag': [
        encodeCloudflareCacheTag('registry'),
        encodeCloudflareCacheTag('registry:package:mod:author.content'),
      ].join(','),
      'Cloudflare-CDN-Cache-Control': 'public, max-age=60',
    });
    expect(createWorkshopProviderCacheHeaders('no-store')).toEqual({
      'Cloudflare-CDN-Cache-Control': 'no-store',
    });
  });

  it('reads only the neutral deployment identity', () => {
    expect(resolveWorkshopRuntimeEnvironment({
      DAOYUAN_ENVIRONMENT: 'production',
    })).toBe('production');
    expect(() => resolveWorkshopRuntimeEnvironment({})).toThrow(
      'Workshop runtime environment is invalid',
    );
  });

  it('reads only the Cloudflare request identity', () => {
    const request = new Request('https://workshop.example', {
      headers: { 'cf-ray': 'cloudflare-request' },
    });
    expect(readWorkshopProviderRequestId(request)).toBe('cloudflare-request');

    expect(readWorkshopProviderRequestId({
      headers: { 'cf-ray': 'cloudflare-dictionary-request' },
    })).toBe('cloudflare-dictionary-request');
  });

  it('keeps the public directory projection out of request-time rendering', async () => {
    await waitForWorkshopPublicDirectoryRequest();
    expect(providerMocks.connection).not.toHaveBeenCalled();
  });

  it('maps Registry fetch cache semantics to Workers fetch', async () => {
    const response = new Response(null, { status: 204 });
    const fetchImplementation = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValue(response);
    const input = 'https://registry.example/generations/1/index.json';
    const signal = new AbortController().signal;

    await fetchWorkshopRegistryObject(input, { cache: 'force-cache', signal });
    expect(fetchImplementation).toHaveBeenLastCalledWith(input, { signal });

    await fetchWorkshopRegistryObject(input, { cache: 'no-store', signal });
    expect(fetchImplementation).toHaveBeenLastCalledWith(input, {
      cache: 'no-store',
      signal,
    });
  });
});
