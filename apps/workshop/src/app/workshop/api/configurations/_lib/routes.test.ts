import { readFile } from 'node:fs/promises';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const runtime = vi.hoisted(() => ({
  list: vi.fn(),
  get: vi.fn(),
}));
const legacyService = vi.hoisted(() => ({
  getWorkshopConfigurationRequestService: vi.fn(),
}));

vi.mock('./runtime-handlers', () => ({
  workshopConfigurationHttpHandlers: runtime,
}));
vi.mock('@/modules/configuration/server', () => legacyService);

import * as detailRoute from '../[configurationId]/route';
import * as upgradePlansRoute from '../[configurationId]/upgrade-plans/route';
import * as upgradesRoute from '../[configurationId]/upgrades/route';
import * as bootstrapRoute from '../bootstrap/route';
import * as rootRoute from '../route';
import { workshopConfigurationWriteRetirementResponseCodec } from './retirement';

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

describe('retired Workshop configuration mutation routes', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns 410 before body, query, origin, parameters, auth, or services', async () => {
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
    expect(runtime.list).not.toHaveBeenCalled();
    expect(runtime.get).not.toHaveBeenCalled();
    expect(legacyService.getWorkshopConfigurationRequestService).not.toHaveBeenCalled();
  });

  it('keeps GET methods delegated to the existing runtime handlers', async () => {
    const listResponse = new Response(null, { status: 204 });
    const getResponse = new Response(null, { status: 204 });
    runtime.list.mockResolvedValueOnce(listResponse);
    runtime.get.mockResolvedValueOnce(getResponse);
    const listRequest = new Request(`${publicSiteOrigin}/workshop/api/configurations`);
    const getRequest = new Request(`${publicSiteOrigin}/workshop/api/configurations/id`);
    const context = { params: Promise.resolve({ configurationId: 'id' }) };

    await expect(rootRoute.GET(listRequest)).resolves.toBe(listResponse);
    await expect(detailRoute.GET(getRequest, context)).resolves.toBe(getResponse);
    expect(runtime.list).toHaveBeenCalledWith(listRequest);
    expect(runtime.get).toHaveBeenCalledWith(getRequest, context.params);
  });

  it('keeps mutation routes source-independent from the legacy runtime service', async () => {
    const [root, bootstrap, detail, upgradePlans, upgrades] = await Promise.all([
      readFile(new URL('../route.ts', import.meta.url), 'utf8'),
      readFile(new URL('../bootstrap/route.ts', import.meta.url), 'utf8'),
      readFile(new URL('../[configurationId]/route.ts', import.meta.url), 'utf8'),
      readFile(new URL('../[configurationId]/upgrade-plans/route.ts', import.meta.url), 'utf8'),
      readFile(new URL('../[configurationId]/upgrades/route.ts', import.meta.url), 'utf8'),
    ]);

    expect(root).not.toContain('workshopConfigurationHttpHandlers.create');
    expect(detail).not.toMatch(/workshopConfigurationHttpHandlers\.(?:patch|delete)/u);
    for (const source of [bootstrap, upgradePlans, upgrades]) {
      expect(source).not.toContain('runtime-handlers');
      expect(source).not.toContain('@/modules/configuration/server');
      expect(source).not.toContain('@/modules/identity');
      expect(source).not.toContain('@/platform/database');
    }
  });
});
