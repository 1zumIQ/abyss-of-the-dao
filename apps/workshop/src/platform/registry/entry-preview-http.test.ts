import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';
import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { createWorkshopEntryPreviewHttpHandler } from './entry-preview-http';
import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { createWorkshopModalTestDocument, workshopModalTestIds } from '@daoyuan/registry/testing/modal-asset-fixture';

const params = { packageId: 'dlc:daoyuan.cloud_guest', version: '1.2.0', entryId: workshopModalTestIds.entryId };
const pathname = `/workshop/api/registry/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0/entries/${params.entryId}/preview`;
const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' };
const asset = workshopModalAssetCodecV4.encode({ type: 'workshop', ...params, entryType: 'character', document: createWorkshopModalTestDocument() });

describe('authenticated entry preview HTTP', () => {
  it.each(['GET', 'HEAD'])('reads only the published Production projection anonymously with %s', async method => {
    const authorize = vi.fn();
    const loadEntry = vi.fn(async () => ({ ...params, asset }));
    const response = await createWorkshopEntryPreviewHttpHandler({
      environment: { ...environment, DAOYUAN_ENVIRONMENT: 'production' }, authorize, loadEntry,
    })(new Request(`https://daoyuan.example${pathname}`, { method, headers: { Cookie: 'untrusted=ignored' } }), params);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('public, max-age=0, must-revalidate');
    expect(response.headers.get('cache-tag')?.split(',')).toEqual([
      'workshop-registry-public:v1:production',
      `workshop-registry-public:v1:production:package:${params.packageId}`,
      `workshop-registry-public:v1:production:release-availability:${params.packageId}:${params.version}`,
    ].map(encodeCloudflareCacheTag));
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(authorize).not.toHaveBeenCalled();
    if (method === 'HEAD') expect(await response.text()).toBe('');
    else expect(await response.json()).toEqual(asset);
  });
  it.each([null, 'failure'])('keeps missing or failed public projections uncached: %s', async outcome => {
    const response = await createWorkshopEntryPreviewHttpHandler({
      environment: { ...environment, DAOYUAN_ENVIRONMENT: 'production' },
      loadEntry: async () => { if (outcome === 'failure') throw new Error('private provider detail'); return null; },
    })(new Request(`https://daoyuan.example${pathname}`), params);
    expect(response.status).toBe(outcome === null ? 404 : 503);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(response.headers.get('cache-tag')).toBeNull();
    expect(await response.text()).not.toContain('private provider detail');
  });
  it.each(['GET', 'HEAD'])('authenticates %s before reading the exact projection', async method => {
    const loadEntry = vi.fn(async () => ({ ...params, asset }));
    const authorize = vi.fn(async () => ({ kind: 'allowed' as const }));
    const response = await createWorkshopEntryPreviewHttpHandler({ environment, authorize, loadEntry })(new Request(`https://daoyuan.example${pathname}`, { method }), params);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cache-tag')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(authorize).toHaveBeenCalledWith(expect.any(Request), { method, canonicalPath: pathname }, environment);
    expect(loadEntry).toHaveBeenCalledWith(params);
    if (method === 'HEAD') expect(await response.text()).toBe('');
    else expect(await response.json()).toEqual(asset);
  });
  it('sends the validated projection with the same bytes the schema-parsing encoder sent', async () => {
    const response = await createWorkshopEntryPreviewHttpHandler({
      environment, authorize: async () => ({ kind: 'allowed' }), loadEntry: async () => ({ ...params, asset }),
    })(new Request(`https://daoyuan.example${pathname}`), params);
    const expected = JSON.stringify(workshopModalAssetCodecV4.persistedSchema.parse(asset));
    expect(await response.text()).toBe(expected);
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('content-length')).toBe(String(new TextEncoder().encode(expected).byteLength));
  });
  it.each([['unauthenticated', 401], ['denied', 403], ['unavailable', 503]] as const)('keeps %s away from content', async (kind, status) => {
    const loadEntry = vi.fn();
    const response = await createWorkshopEntryPreviewHttpHandler({ environment, authorize: async () => ({ kind }), loadEntry })(new Request(`https://daoyuan.example${pathname}`), params);
    expect(response.status).toBe(status);
    expect(loadEntry).not.toHaveBeenCalled();
  });
  it.each(['GET', 'HEAD'])('reports a failed %s read once and correlates its sanitized 503 with the record', async method => {
    const events: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((error, context) => {
      const event = createSanitizedWorkshopFailure(error, 'cloudflare-worker', context);
      if (event) events.push(event);
      return event;
    });
    onTestFinished(() => installWorkshopFailureReporter(() => undefined));
    const response = await createWorkshopEntryPreviewHttpHandler({
      environment,
      authorize: async () => ({ kind: 'allowed' }),
      loadEntry: async () => { throw new Error('private provider URL and credentials'); },
    })(new Request(`https://daoyuan.example${pathname}`, { method }), params);
    expect(response.status).toBe(503);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ boundary: 'http', subsystem: 'registry', operation: 'read_entry_preview', httpStatus: 503, method });
    expect(JSON.stringify(events)).not.toContain('credentials');
    expect(response.headers.get('x-workshop-failure-id')).toBe(events[0]?.failureId);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.text()).toBe('');
  });
  it('forwards the access check failure identity without reporting it twice', async () => {
    const report = vi.fn();
    installWorkshopFailureReporter(report);
    onTestFinished(() => installWorkshopFailureReporter(() => undefined));
    const failureId = '6f1c2a54-9a7e-4c8b-8d2e-3f4a5b6c7d8e';
    const response = await createWorkshopEntryPreviewHttpHandler({
      environment, authorize: async () => ({ kind: 'unavailable', failureId }), loadEntry: vi.fn(),
    })(new Request(`https://daoyuan.example${pathname}`), params);
    expect(response.status).toBe(503);
    expect(response.headers.get('x-workshop-failure-id')).toBe(failureId);
    expect(report).not.toHaveBeenCalled();
  });
  it.each(['?other=1', '/private', '/'])('rejects noncanonical path %s before authorization', async suffix => {
    const authorize = vi.fn();
    const response = await createWorkshopEntryPreviewHttpHandler({ environment, authorize })(new Request(`https://daoyuan.example${pathname}${suffix}`), params);
    expect(response.status).toBe(400);
    expect(authorize).not.toHaveBeenCalled();
  });
  it.each(['GET', 'HEAD'])('reports missing entries with %s and hides protected content', async method => {
    const response = await createWorkshopEntryPreviewHttpHandler({ environment, authorize: async () => ({ kind: 'allowed' }), loadEntry: async () => null })(new Request(`https://daoyuan.example${pathname}`, { method }), params);
    expect(response.status).toBe(404);
    expect(await response.text()).toBe('');
  });
  it('fails closed before authorization when disabled', async () => {
    const authorize = vi.fn();
    const response = await createWorkshopEntryPreviewHttpHandler({ environment: {}, authorize })(new Request(`https://daoyuan.example${pathname}`), params);
    expect(response.status).toBe(404);
    expect(authorize).not.toHaveBeenCalled();
  });
});
