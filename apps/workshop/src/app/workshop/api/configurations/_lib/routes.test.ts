import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as detailRoute from '../[configurationId]/route';
import * as upgradePlansRoute from '../[configurationId]/upgrade-plans/route';
import * as upgradesRoute from '../[configurationId]/upgrades/route';
import * as bootstrapRoute from '../bootstrap/route';
import * as rootRoute from '../route';
import {
  workshopConfigurationReadRetirementResponseCodec,
  workshopConfigurationWriteRetirementResponseCodec,
} from './retirement';
import {
  expectPrivateNoStore,
  jsonMutationRequest,
  workshopRequest as request,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

/** A hostile, malformed write the retired routes must answer without reading. */
function mutationRequest(pathname: string, method: string): Request {
  return jsonMutationRequest(
    `${pathname}?ignored=1`,
    { schemaVersion: 999, data: { malformed: true } },
    { method, headers: { Origin: 'https://foreign.example', 'Sec-Fetch-Site': null } },
  );
}

function forbiddenContext(): never {
  return new Proxy({}, {
    get() {
      throw new Error('Retired writes must not observe route parameters');
    },
  }) as never;
}

const credentialedHeaders = Object.freeze({
  Authorization: 'Bearer ignored',
  Cookie: 'session=ignored',
});

const readCases = [
  ['collection', '/workshop/api/configurations', rootRoute.GET, rootRoute.HEAD],
  [
    'detail',
    '/workshop/api/configurations/not-an-id',
    (value: Request) => detailRoute.GET(value, forbiddenContext()),
    (value: Request) => detailRoute.HEAD(value, forbiddenContext()),
  ],
] as const;

const writeCases = [
  ['create', '/workshop/api/configurations', 'POST', (value: Request) => rootRoute.POST(value)],
  ['bootstrap', '/workshop/api/configurations/bootstrap', 'POST', (value: Request) => bootstrapRoute.POST(value)],
  ['update', '/workshop/api/configurations/not-an-id', 'PATCH', (value: Request) => detailRoute.PATCH(value, forbiddenContext())],
  ['delete', '/workshop/api/configurations/not-an-id', 'DELETE', (value: Request) => detailRoute.DELETE(value, forbiddenContext())],
  [
    'upgrade plan',
    '/workshop/api/configurations/not-an-id/upgrade-plans',
    'POST',
    (value: Request) => upgradePlansRoute.POST(value, forbiddenContext()),
  ],
  [
    'upgrade',
    '/workshop/api/configurations/not-an-id/upgrades',
    'POST',
    (value: Request) => upgradesRoute.POST(value, forbiddenContext()),
  ],
] as const;

describe('retired Workshop configuration routes', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(readCases)(
    'retires %s reads before query, parameters, auth, persistence, or runtime',
    async (_name, pathname, get) => {
      const response = get(request(`${pathname}?cursor=malformed&ignored=1`, {
        headers: credentialedHeaders,
      }));

      expect(response.status).toBe(410);
      expectPrivateNoStore(response);
      expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
      expect(
        workshopConfigurationReadRetirementResponseCodec.safeDecode(
          await response.json(),
        ).success,
      ).toBe(true);
    },
  );

  it.each(readCases)('returns a bodyless %s HEAD with the exact GET metadata', async (
    _name,
    pathname,
    get,
    head,
  ) => {
    const value = request(`${pathname}?ignored=1`, { method: 'HEAD' });

    const getResponse = get(value);
    const headResponse = head(value);

    expect(headResponse.status).toBe(getResponse.status);
    expect([...headResponse.headers]).toEqual([...getResponse.headers]);
    expect(headResponse.body).toBeNull();
    await expect(headResponse.text()).resolves.toBe('');
  });

  it.each(writeCases)(
    'retires %s writes before body, query, origin, parameters, auth, or services',
    async (_name, pathname, method, call) => {
      const value = mutationRequest(pathname, method);

      const response = call(value);

      expect(response.status).toBe(410);
      expect(value.bodyUsed).toBe(false);
      const decoded = workshopConfigurationWriteRetirementResponseCodec.safeDecode(
        await response.json(),
      );
      expect(decoded.success).toBe(true);
    },
  );
});
