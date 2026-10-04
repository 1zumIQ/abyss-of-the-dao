import { describe, expect, it, vi } from 'vitest';
import { createWorkshopEntryPreviewHttpHandler } from './entry-preview-http';
import { workshopModalAssetCodecV4 } from '@daoyuan/catalog/modal/asset';
import { createWorkshopModalTestDocument, workshopModalTestIds } from '#test/workshop-modal-asset-fixture';

const params = { packageId: 'dlc:daoyuan.cloud_guest', version: '1.2.0', entryId: workshopModalTestIds.entryId };
const pathname = `/workshop/api/registry/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0/entries/${params.entryId}/preview`;
const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' };
const asset = workshopModalAssetCodecV4.encode({ type: 'workshop', ...params, entryType: 'character', document: createWorkshopModalTestDocument() });

describe('authenticated entry preview HTTP', () => {
  it.each(['GET', 'HEAD'])('authenticates %s before reading the exact projection', async method => {
    const loadEntry = vi.fn(async () => ({ ...params, asset }));
    const authorize = vi.fn(async () => ({ kind: 'allowed' as const }));
    const response = await createWorkshopEntryPreviewHttpHandler({ environment, authorize, loadEntry })(new Request(`https://daoyuan.example${pathname}`, { method }), params);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(authorize).toHaveBeenCalledWith(expect.any(Request), { method, canonicalPath: pathname }, environment);
    expect(loadEntry).toHaveBeenCalledWith(params);
    if (method === 'HEAD') expect(await response.text()).toBe('');
    else expect(await response.json()).toEqual(asset);
  });
  it.each([['unauthenticated', 401], ['denied', 403], ['unavailable', 503]] as const)('keeps %s away from content', async (kind, status) => {
    const loadEntry = vi.fn();
    const response = await createWorkshopEntryPreviewHttpHandler({ environment, authorize: async () => ({ kind }), loadEntry })(new Request(`https://daoyuan.example${pathname}`), params);
    expect(response.status).toBe(status);
    expect(loadEntry).not.toHaveBeenCalled();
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
