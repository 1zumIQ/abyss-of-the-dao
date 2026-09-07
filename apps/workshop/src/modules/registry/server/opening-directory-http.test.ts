import { describe, expect, it, vi } from 'vitest';
import type { WorkshopAccessResult } from '@/modules/access/server/policy';
import { createWorkshopOpeningDirectoryHttpHandler } from './opening-directory-http';
import { MaterializedOpeningDirectoryReadError } from './materialized-opening-directory';

const request = () => new Request('https://workshop.example/workshop/api/registry/opening-directory');
const directory = '{"data":{"atoms":{},"presets":[],"sources":[]},"schemaVersion":1}';
const enabled = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' };

function handler(access: WorkshopAccessResult) {
  const readAccess = vi.fn(async () => access);
  const loadDirectory = vi.fn(async () => directory);
  return { readAccess, loadDirectory, get: createWorkshopOpeningDirectoryHttpHandler({ environment: enabled, readAccess, loadDirectory }) };
}
function expectNoStore(response: Response) {
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('vercel-cdn-cache-control') ?? response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
  expect(response.headers.get('access-control-allow-origin')).toBeNull();
}

describe('protected opening directory HTTP operation', () => {
  it('returns the exact canonical directory with private provider no-store headers', async () => {
    const source = handler({ kind: 'allowed', source: 'access-flag' });
    const response = await source.get(request());
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(directory);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expectNoStore(response);
    await source.get(request());
    expect(source.readAccess).toHaveBeenCalledTimes(2);
    expect(source.loadDirectory).toHaveBeenCalledTimes(2);
  });

  it.each([
    [{ kind: 'unauthenticated' }, 401, 'unauthenticated'],
    [{ kind: 'denied' }, 403, 'forbidden'],
    [{ kind: 'unavailable', reason: 'session' }, 503, 'unavailable'],
  ] as const)('gates %j without loading protected directory content', async (access, status, code) => {
    const source = handler(access);
    const response = await source.get(request());
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ schemaVersion: 1, data: { code } });
    expectNoStore(response);
    expect(source.loadDirectory).not.toHaveBeenCalled();
  });

  it.each([undefined, 'false', '1', 'TRUE'])('fails closed when the zone flag is %s', async (flag) => {
    const readAccess = vi.fn(async () => ({ kind: 'allowed', source: 'development' } as const));
    const loadDirectory = vi.fn(async () => directory);
    const get = createWorkshopOpeningDirectoryHttpHandler({ environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: flag }, readAccess, loadDirectory });
    const response = await get(request());
    expect(response.status).toBe(404);
    expectNoStore(response);
    expect(readAccess).not.toHaveBeenCalled();
    expect(loadDirectory).not.toHaveBeenCalled();
  });

  it.each(['unavailable', 'incompatible', 'invalid-directory'] as const)('reports only the finite %s failure without server details', async code => {
    const get = createWorkshopOpeningDirectoryHttpHandler({ environment: enabled, readAccess: async () => ({ kind: 'allowed', source: 'access-flag' }), loadDirectory: async () => { throw new MaterializedOpeningDirectoryReadError(code); } });
    const response = await get(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ schemaVersion: 1, data: { code } });
    expectNoStore(response);
  });

  it('maps unexpected access or provider errors to unavailable and retains no-store', async () => {
    const get = createWorkshopOpeningDirectoryHttpHandler({ environment: enabled, readAccess: async () => { throw new Error('private provider URL and credentials'); } });
    const response = await get(request());
    expect(await response.text()).not.toContain('credentials');
    expect(response.status).toBe(503);
    expectNoStore(response);
  });
});
