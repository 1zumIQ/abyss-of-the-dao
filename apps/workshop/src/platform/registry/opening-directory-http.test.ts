import { afterEach, describe, expect, it, vi } from 'vitest';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import type { WorkshopAccessResult } from '@daoyuan/workshop-governance/access/server';
import { createWorkshopOpeningDirectoryHttpHandler } from './opening-directory-http';
import { MaterializedOpeningDirectoryReadError } from '@daoyuan/registry/server/materialized/opening-directory';
import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

const request = () => new Request('https://workshop.example/workshop/api/registry/opening-directory');
const directory = '{"data":{"atoms":{},"presets":[],"sources":[]},"schemaVersion":1}';
const enabled = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' };

function handler(access: WorkshopAccessResult) {
  const authorize = vi.fn(async () => access);
  const loadDirectory = vi.fn(async () => directory);
  return { authorize, loadDirectory, get: createWorkshopOpeningDirectoryHttpHandler({ environment: enabled, authorize, loadDirectory }) };
}
function expectNoStore(response: Response) {
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
  expect(response.headers.get('access-control-allow-origin')).toBeNull();
}

afterEach(() => installWorkshopFailureReporter(() => undefined));

describe('protected opening directory HTTP operation', () => {
  it.each(['GET', 'HEAD'])('serves only the published Production directory without a grant for %s', async method => {
    const authorize = vi.fn();
    const get = createWorkshopOpeningDirectoryHttpHandler({
      environment: { ...enabled, DAOYUAN_ENVIRONMENT: 'production' }, authorize, loadDirectory: async () => directory,
    });
    const response = await get(new Request(request(), { method }));
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('cache-tag')?.split(',')).toEqual([
      'workshop-registry-public:v1:production',
      'workshop-registry-public:v1:production:opening-directory',
    ].map(encodeCloudflareCacheTag));
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(await response.text()).toBe(method === 'HEAD' ? '' : directory);
    expect(authorize).not.toHaveBeenCalled();
  });
  it('returns the exact canonical directory with private provider no-store headers', async () => {
    const source = handler({ kind: 'allowed', source: 'access-flag', session: null });
    const response = await source.get(request());
    expect(response.status).toBe(200);
    expect(await response.text()).toBe(directory);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expectNoStore(response);
    expect(response.headers.get('cache-tag')).toBeNull();
    await source.get(request());
    expect(source.authorize).toHaveBeenCalledTimes(2);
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

  it.each(['allowed', 'unauthenticated', 'denied', 'unavailable'] as const)('HEAD %s keeps authorization and returns no body', async kind => {
    const loadDirectory = vi.fn(async () => directory);
    const get = createWorkshopOpeningDirectoryHttpHandler({ environment: enabled, authorize: async () => ({ kind }), loadDirectory });
    const response = await get(new Request(request(), { method: 'HEAD' }));
    expect(response.status).toBe(kind === 'allowed' ? 200 : kind === 'unauthenticated' ? 401 : kind === 'denied' ? 403 : 503);
    expect(await response.text()).toBe('');
    if (kind !== 'allowed') expect(loadDirectory).not.toHaveBeenCalled();
  });

  it.each(['?extra=1', '/', '/private'])('rejects noncanonical directory request %s before authorization', async suffix => {
    const authorize = vi.fn();
    const get = createWorkshopOpeningDirectoryHttpHandler({ environment: enabled, authorize });
    const response = await get(new Request(request().url + suffix));
    expect(response.status).toBe(400);
    expect(authorize).not.toHaveBeenCalled();
  });

  it('does not load directory bytes when consumer quota is exhausted', async () => {
    const loadDirectory = vi.fn();
    const get = createWorkshopOpeningDirectoryHttpHandler({ environment: enabled, authorize: async () => ({ kind: 'limited', retryAfterSeconds: 30 }), loadDirectory });
    const response = await get(request());
    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('30');
    expect(loadDirectory).not.toHaveBeenCalled();
  });

  it.each([undefined, 'false', '1', 'TRUE'])('fails closed when the zone flag is %s', async (flag) => {
    const authorize = vi.fn(async () => ({ kind: 'allowed', source: 'development' } as const));
    const loadDirectory = vi.fn(async () => directory);
    const get = createWorkshopOpeningDirectoryHttpHandler({ environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: flag }, authorize, loadDirectory });
    const response = await get(request());
    expect(response.status).toBe(404);
    expectNoStore(response);
    expect(authorize).not.toHaveBeenCalled();
    expect(loadDirectory).not.toHaveBeenCalled();
  });

  it.each(['unavailable', 'incompatible', 'invalid-directory'] as const)('reports only the finite %s failure without server details', async code => {
    const get = createWorkshopOpeningDirectoryHttpHandler({ environment: enabled, authorize: async () => ({ kind: 'allowed', source: 'access-flag' }), loadDirectory: async () => { throw new MaterializedOpeningDirectoryReadError(code); } });
    const response = await get(request());
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ schemaVersion: 1, data: { code } });
    expectNoStore(response);
  });

  it('maps unexpected access or provider errors to unavailable and retains no-store', async () => {
    const get = createWorkshopOpeningDirectoryHttpHandler({ environment: enabled, authorize: async () => { throw new Error('private provider URL and credentials'); } });
    const response = await get(request());
    expect(await response.text()).not.toContain('credentials');
    expect(response.status).toBe(503);
    expectNoStore(response);
  });

  it.each(['GET', 'HEAD'])('correlates a failed %s directory read with its single failure record', async method => {
    const events: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const event = createSanitizedWorkshopFailure(error, 'cloudflare-worker', context);
      if (event) events.push(event);
      return event;
    });
    const get = createWorkshopOpeningDirectoryHttpHandler({
      environment: enabled,
      authorize: async () => ({ kind: 'allowed', source: 'access-flag' }),
      loadDirectory: async () => { throw new MaterializedOpeningDirectoryReadError('incompatible', { cause: new Error('private provider URL') }); },
    });
    const response = await get(new Request(request(), { method }));
    expect(response.status).toBe(503);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ boundary: 'http', subsystem: 'registry', operation: 'read_opening_directory', httpStatus: 503, httpCode: 'incompatible', method });
    expect(response.headers.get('x-workshop-failure-id')).toBe(events[0]?.failureId);
    expect(await response.text()).toBe(method === 'HEAD' ? '' : JSON.stringify({ schemaVersion: 1, data: { code: 'incompatible' } }));
    expectNoStore(response);
  });

  it('forwards the access check failure identity without reporting it twice', async () => {
    const report = vi.fn();
    installWorkshopFailureReporter(report);
    const failureId = '6f1c2a54-9a7e-4c8b-8d2e-3f4a5b6c7d8e';
    const response = await handler({ kind: 'unavailable', reason: 'session', failureId }).get(request());
    expect(response.status).toBe(503);
    expect(response.headers.get('x-workshop-failure-id')).toBe(failureId);
    expect(report).not.toHaveBeenCalled();
  });

  it('omits the failure identity when no failure record was produced', async () => {
    const get = createWorkshopOpeningDirectoryHttpHandler({ environment: enabled, authorize: async () => ({ kind: 'allowed', source: 'access-flag' }), loadDirectory: async () => { throw new Error('offline'); } });
    const response = await get(request());
    expect(response.status).toBe(503);
    expect(response.headers.get('x-workshop-failure-id')).toBeNull();
  });
});
