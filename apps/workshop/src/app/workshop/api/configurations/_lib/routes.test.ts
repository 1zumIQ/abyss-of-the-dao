import { readFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const legacyModuleLoads = vi.hoisted(() => ({
  runtime: 0,
  service: 0,
}));

vi.mock('./runtime-handlers', () => {
  legacyModuleLoads.runtime += 1;
  return {
    workshopConfigurationHttpHandlers: {
      list: vi.fn(),
      get: vi.fn(),
    },
  };
});
vi.mock('@/modules/configuration/server', () => {
  legacyModuleLoads.service += 1;
  return { getWorkshopConfigurationRequestService: vi.fn() };
});

import * as detailRoute from '../[configurationId]/route';
import * as upgradePlansRoute from '../[configurationId]/upgrade-plans/route';
import * as upgradesRoute from '../[configurationId]/upgrades/route';
import * as bootstrapRoute from '../bootstrap/route';
import * as rootRoute from '../route';
import {
  workshopConfigurationReadRetirementResponseCodec,
  workshopConfigurationWriteRetirementResponseCodec,
} from './retirement';

const publicSiteOrigin = 'https://daoyuan.example';

function mutationRequest(pathname: string, method: string): Request {
  return new Request(`${publicSiteOrigin}${pathname}?ignored=1`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Origin: 'https://foreign.example',
    },
    body: JSON.stringify({ schemaVersion: 999, data: { malformed: true } }),
  });
}

function forbiddenContext(): never {
  return new Proxy({}, {
    get() {
      throw new Error('Retired writes must not observe route parameters');
    },
  }) as never;
}

function expectPrivateNoStoreHeaders(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('x-robots-tag')).toBe(
    'noindex, nofollow, noarchive',
  );
}

describe('retired Workshop configuration routes', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('retires reads before query, parameters, auth, persistence, or runtime', async () => {
    const listRequest = new Request(
      `${publicSiteOrigin}/workshop/api/configurations?cursor=malformed&ignored=1`,
      {
        headers: {
          Authorization: 'Bearer ignored',
          Cookie: 'session=ignored',
        },
      },
    );
    const detailRequest = new Request(
      `${publicSiteOrigin}/workshop/api/configurations/not-an-id?ignored=1`,
      {
        headers: {
          Authorization: 'Bearer ignored',
          Cookie: 'session=ignored',
        },
      },
    );

    for (const response of [
      rootRoute.GET(listRequest),
      detailRoute.GET(detailRequest, forbiddenContext()),
    ]) {
      expect(response.status).toBe(410);
      expectPrivateNoStoreHeaders(response);
      expect(
        workshopConfigurationReadRetirementResponseCodec.safeDecode(
          await response.json(),
        ).success,
      ).toBe(true);
    }
    expect(legacyModuleLoads).toEqual({ runtime: 0, service: 0 });
  });

  it('returns bodyless HEAD responses with the exact GET metadata', async () => {
    const listRequest = new Request(
      `${publicSiteOrigin}/workshop/api/configurations?ignored=1`,
      { method: 'HEAD' },
    );
    const detailRequest = new Request(
      `${publicSiteOrigin}/workshop/api/configurations/not-an-id?ignored=1`,
      { method: 'HEAD' },
    );
    const collectionGet = rootRoute.GET(listRequest);
    const collectionHead = rootRoute.HEAD(listRequest);
    const detailGet = detailRoute.GET(detailRequest, forbiddenContext());
    const detailHead = detailRoute.HEAD(detailRequest, forbiddenContext());

    for (const [getResponse, headResponse] of [
      [collectionGet, collectionHead],
      [detailGet, detailHead],
    ]) {
      expect(headResponse.status).toBe(getResponse.status);
      expect([...headResponse.headers]).toEqual([...getResponse.headers]);
      expect(headResponse.body).toBeNull();
      await expect(headResponse.text()).resolves.toBe('');
    }
    expect(legacyModuleLoads).toEqual({ runtime: 0, service: 0 });
  });

  it('retires writes before body, query, origin, parameters, auth, or services', async () => {
    const createRequest = mutationRequest('/workshop/api/configurations', 'POST');
    const bootstrapRequest = mutationRequest(
      '/workshop/api/configurations/bootstrap',
      'POST',
    );
    const patchRequest = mutationRequest(
      '/workshop/api/configurations/not-an-id',
      'PATCH',
    );
    const deleteRequest = mutationRequest(
      '/workshop/api/configurations/not-an-id',
      'DELETE',
    );
    const planRequest = mutationRequest(
      '/workshop/api/configurations/not-an-id/upgrade-plans',
      'POST',
    );
    const upgradeRequest = mutationRequest(
      '/workshop/api/configurations/not-an-id/upgrades',
      'POST',
    );
    const cases = [
      { request: createRequest, call: () => rootRoute.POST(createRequest) },
      { request: bootstrapRequest, call: () => bootstrapRoute.POST(bootstrapRequest) },
      {
        request: patchRequest,
        call: () => detailRoute.PATCH(patchRequest, forbiddenContext()),
      },
      {
        request: deleteRequest,
        call: () => detailRoute.DELETE(deleteRequest, forbiddenContext()),
      },
      {
        request: planRequest,
        call: () => upgradePlansRoute.POST(planRequest, forbiddenContext()),
      },
      {
        request: upgradeRequest,
        call: () => upgradesRoute.POST(upgradeRequest, forbiddenContext()),
      },
    ];

    for (const { call, request } of cases) {
      const response = call();
      expect(response.status).toBe(410);
      expect(request.bodyUsed).toBe(false);
      const decoded = workshopConfigurationWriteRetirementResponseCodec.safeDecode(
        await response.json(),
      );
      expect(decoded.success).toBe(true);
      expect(request.bodyUsed).toBe(false);
    }
    expect(legacyModuleLoads).toEqual({ runtime: 0, service: 0 });
  });

  it('keeps every retired route source-independent from legacy services', async () => {
    const [root, bootstrap, detail, upgradePlans, upgrades, retirement] = await Promise.all([
      readFile(new URL('../route.ts', import.meta.url), 'utf8'),
      readFile(new URL('../bootstrap/route.ts', import.meta.url), 'utf8'),
      readFile(new URL('../[configurationId]/route.ts', import.meta.url), 'utf8'),
      readFile(new URL('../[configurationId]/upgrade-plans/route.ts', import.meta.url), 'utf8'),
      readFile(new URL('../[configurationId]/upgrades/route.ts', import.meta.url), 'utf8'),
      readFile(new URL('./retirement.ts', import.meta.url), 'utf8'),
    ]);

    for (const source of [root, bootstrap, detail, upgradePlans, upgrades, retirement]) {
      expect(source).not.toContain('runtime-handlers');
      expect(source).not.toContain('@/modules/configuration/server');
      expect(source).not.toContain('@/modules/identity');
      expect(source).not.toContain('@/platform/database');
    }
  });
});
