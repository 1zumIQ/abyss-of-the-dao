import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getCollectedFetchTags, runWithFetchCache } from 'vinext/shims/fetch-cache';

import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { createWorkshopModalTestDocument, workshopModalTestIds } from '@daoyuan/registry/testing/modal-asset-fixture';
import { loadWorkshopModalEntry } from '@/platform/registry/materialized-runtime';
import WorkshopModalEntryEmbedPage from './page';

vi.mock('next/navigation', () => ({ notFound: () => { throw new Error('NEXT_NOT_FOUND'); } }));
vi.mock('@/platform/registry/materialized-runtime', () => ({ loadWorkshopModalEntry: vi.fn() }));

const { packageId, version, entryId } = workshopModalTestIds;
const identity = { packageId, version, entryId };
const params = Promise.resolve({ ...identity, packageId: encodeURIComponent(packageId) });
const document = createWorkshopModalTestDocument();
const load = vi.mocked(loadWorkshopModalEntry);

describe('Workshop entry embed', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'production');
  });
  afterEach(() => { vi.unstubAllEnvs(); load.mockReset(); });

  it('serves the exact published body and release link in the initial document with Registry cache tags', async () => {
    const asset = workshopModalAssetCodecV4.encode({ ...identity, type: 'workshop', entryType: 'character', document });
    load.mockResolvedValue(asset);
    await runWithFetchCache(async () => {
      const html = renderToStaticMarkup(await WorkshopModalEntryEmbedPage({ params }));
      expect(html).toContain('这是一段词条内容。');
      expect(html).toContain('/workshop/packages/dlc%3Adaoyuan.cloud_guest/releases/1.2.0');
      expect(load).toHaveBeenCalledWith(identity);
      expect(getCollectedFetchTags()).toEqual(expect.arrayContaining([
        'workshop-registry-public:v1:production',
        `workshop-registry-public:v1:production:package:${packageId}`,
        `workshop-registry-public:v1:production:release-availability:${packageId}:${version}`,
      ]));
    });
  });

  it('keeps Preview content behind the browser consumer grant', async () => {
    vi.stubEnv('DAOYUAN_ENVIRONMENT', 'preview');
    await runWithFetchCache(async () => {
      const html = renderToStaticMarkup(await WorkshopModalEntryEmbedPage({ params }));
      expect(html).toContain('aria-busy="true"');
      expect(load).not.toHaveBeenCalled();
      expect(getCollectedFetchTags()).toEqual([]);
    });
  });

  it('returns not found for a missing entry and includes the scope refreshed on publication', async () => {
    load.mockResolvedValue(null);
    await runWithFetchCache(async () => {
      await expect(WorkshopModalEntryEmbedPage({ params })).rejects.toThrow('NEXT_NOT_FOUND');
      expect(getCollectedFetchTags()).toContain(`workshop-registry-public:v1:production:package-history:${packageId}`);
    });
  });

  it('does not turn a failed verification into a missing or empty entry', async () => {
    const failure = new Error('Registry unavailable');
    load.mockRejectedValue(failure);
    await expect(WorkshopModalEntryEmbedPage({ params })).rejects.toBe(failure);
  });

  it('rejects malformed identities and disabled routes before reading the Registry', async () => {
    await expect(WorkshopModalEntryEmbedPage({ params: Promise.resolve({ ...identity, version: 'latest' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'false');
    await expect(WorkshopModalEntryEmbedPage({ params })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(load).not.toHaveBeenCalled();
  });
});
