import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';

const providerMocks = vi.hoisted(() => ({
  connection: vi.fn(async () => undefined),
}));

vi.mock('next/server', () => ({
  connection: providerMocks.connection,
}));

import {
  createWorkshopProviderCacheHeaders as createCloudflareCacheHeaders,
  WORKSHOP_CDN_PROVIDER as CLOUDFLARE_CDN_PROVIDER,
} from './cloudflare/cache-headers';
import {
  readWorkshopProviderRequestId as readCloudflareRequestIdentity,
} from './cloudflare/request-identity';
import {
  fetchWorkshopRegistryObject as fetchCloudflareRegistryObject,
} from './cloudflare/registry-fetch';
import {
  waitForWorkshopPublicDirectoryRequest as waitForCloudflareDirectoryRequest,
} from './cloudflare/public-directory-request';
import {
  resolveWorkshopRuntimeEnvironment as resolveCloudflareEnvironment,
} from './cloudflare/runtime-environment';
import {
  isWorkshopProviderWorkflowMachineRoute as isCloudflareWorkflowMachineRoute,
} from './cloudflare/workflow-machine-route';
import {
  createWorkshopProviderCacheHeaders as createVercelCacheHeaders,
  WORKSHOP_CDN_PROVIDER as VERCEL_CDN_PROVIDER,
} from './vercel/cache-headers';
import {
  readWorkshopProviderRequestId as readVercelRequestIdentity,
} from './vercel/request-identity';
import {
  fetchWorkshopRegistryObject as fetchVercelRegistryObject,
} from './vercel/registry-fetch';
import {
  waitForWorkshopPublicDirectoryRequest as waitForVercelDirectoryRequest,
} from './vercel/public-directory-request';
import {
  resolveWorkshopRuntimeEnvironment as resolveVercelEnvironment,
} from './vercel/runtime-environment';
import {
  isWorkshopProviderWorkflowMachineRoute as isVercelWorkflowMachineRoute,
} from './vercel/workflow-machine-route';

describe('Workshop provider leaf contracts', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('emits only the selected CDN headers', () => {
    expect(CLOUDFLARE_CDN_PROVIDER).toBe('cloudflare');
    expect(createCloudflareCacheHeaders('public, max-age=60', 'registry')).toEqual({
      'Cache-Tag': encodeCloudflareCacheTag('registry'),
      'Cloudflare-CDN-Cache-Control': 'public, max-age=60',
    });

    expect(VERCEL_CDN_PROVIDER).toBe('vercel');
    expect(createVercelCacheHeaders('public, max-age=60', 'registry')).toEqual({
      'Vercel-CDN-Cache-Control': 'public, max-age=60',
      'Vercel-Cache-Tag': 'registry',
    });
  });

  it('reads only the selected deployment identity', () => {
    const environment = {
      DAOYUAN_ENVIRONMENT: 'production',
      VERCEL_ENV: 'preview',
    };
    expect(resolveCloudflareEnvironment(environment)).toBe('production');
    expect(resolveVercelEnvironment(environment)).toBe('preview');
  });

  it('reads only the selected request identity', () => {
    const request = new Request('https://workshop.example', {
      headers: {
        'cf-ray': 'cloudflare-request',
        'x-vercel-id': 'vercel-request',
      },
    });
    expect(readCloudflareRequestIdentity(request)).toBe('cloudflare-request');
    expect(readVercelRequestIdentity(request)).toBe('vercel-request');

    expect(readCloudflareRequestIdentity({
      headers: { 'cf-ray': 'cloudflare-dictionary-request' },
    })).toBe('cloudflare-dictionary-request');
    expect(readVercelRequestIdentity({
      headers: { 'x-vercel-id': 'private value with spaces' },
    })).toBeNull();
  });

  it('exposes Workflow machine routes only in the Vercel provider', () => {
    expect(isCloudflareWorkflowMachineRoute('/.well-known/workflow/v1/step'))
      .toBe(false);
    expect(isVercelWorkflowMachineRoute('/.well-known/workflow/v1/step'))
      .toBe(true);
  });

  it('defers only the historical Vercel directory to request time', async () => {
    await waitForCloudflareDirectoryRequest();
    expect(providerMocks.connection).not.toHaveBeenCalled();

    await waitForVercelDirectoryRequest();
    expect(providerMocks.connection).toHaveBeenCalledOnce();
  });

  it('maps Registry fetch cache semantics to each runtime', async () => {
    const response = new Response(null, { status: 204 });
    const fetchImplementation = vi.spyOn(globalThis, 'fetch')
      .mockResolvedValue(response);
    const input = 'https://registry.example/generations/1/index.json';
    const signal = new AbortController().signal;

    await fetchCloudflareRegistryObject(input, { cache: 'force-cache', signal });
    expect(fetchImplementation).toHaveBeenLastCalledWith(input, { signal });

    await fetchCloudflareRegistryObject(input, { cache: 'no-store', signal });
    expect(fetchImplementation).toHaveBeenLastCalledWith(input, {
      cache: 'no-store',
      signal,
    });

    await fetchVercelRegistryObject(input, { cache: 'force-cache', signal });
    expect(fetchImplementation).toHaveBeenLastCalledWith(input, {
      cache: 'force-cache',
      signal,
    });
  });
});
