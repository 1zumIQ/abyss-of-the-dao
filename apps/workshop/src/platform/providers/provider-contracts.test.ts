import { describe, expect, it } from 'vitest';

import {
  createWorkshopProviderCacheHeaders as createCloudflareCacheHeaders,
  WORKSHOP_CDN_PROVIDER as CLOUDFLARE_CDN_PROVIDER,
} from './cloudflare/cache-headers';
import {
  readWorkshopProviderRequestId as readCloudflareRequestIdentity,
} from './cloudflare/request-identity';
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
  resolveWorkshopRuntimeEnvironment as resolveVercelEnvironment,
} from './vercel/runtime-environment';
import {
  isWorkshopProviderWorkflowMachineRoute as isVercelWorkflowMachineRoute,
} from './vercel/workflow-machine-route';

describe('Workshop provider leaf contracts', () => {
  it('emits only the selected CDN headers', () => {
    expect(CLOUDFLARE_CDN_PROVIDER).toBe('cloudflare');
    expect(createCloudflareCacheHeaders('public, max-age=60', 'registry')).toEqual({
      'Cache-Tag': 'registry',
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
  });

  it('exposes Workflow machine routes only in the Vercel provider', () => {
    expect(isCloudflareWorkflowMachineRoute('/.well-known/workflow/v1/step'))
      .toBe(false);
    expect(isVercelWorkflowMachineRoute('/.well-known/workflow/v1/step'))
      .toBe(true);
  });
});
