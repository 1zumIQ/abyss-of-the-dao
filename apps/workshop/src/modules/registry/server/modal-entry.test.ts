import { describe, expect, it, vi } from 'vitest';

import { workshopModalAssetCodecV4 } from '@daoyuan/catalog/modal/asset';

import {
  createWorkshopModalTestDocument,
  workshopModalTestIds,
} from '#test/workshop-modal-asset-fixture';
import { WorkshopRegistryError } from '@/modules/registry/domain/errors';
import {
  loadWorkshopModalEntryWithDependencies,
  type WorkshopModalEntryDependencies,
} from './modal-entry';

const { entryId } = workshopModalTestIds;
const document = createWorkshopModalTestDocument();

const contentBaseUrl = 'https://assets.example/';
const releaseAssets = {
  'asset-guest': { pathname: 'guest.webp', width: 800, height: 1200 },
};

function dependencies(entry: unknown, loadVerified?: ReturnType<typeof vi.fn>) {
  const snapshot = { index: { packages: [] }, descriptor: { contentBaseUrl } };
  const fetchReleaseDocumentBytes = vi.fn();
  const verifiedLoader = loadVerified ?? vi.fn().mockResolvedValue({
    document: { entries: { [entryId]: entry }, assets: releaseAssets },
  });
  return {
    snapshot,
    fetchReleaseDocumentBytes,
    loadVerified: verifiedLoader,
    value: {
      loadSnapshot: vi.fn(async () => snapshot),
      getRuntime: vi.fn(() => ({ loadSnapshot: vi.fn(), fetchReleaseDocumentBytes })),
      loadVerified: verifiedLoader,
    } as unknown as WorkshopModalEntryDependencies,
  };
}

describe('Workshop modal entry projection', () => {
  it('reads one fixed snapshot and encodes only the exact character entry', async () => {
    const harness = dependencies({ type: 'character', defaultEnabled: true, content: document });
    const result = await loadWorkshopModalEntryWithDependencies({
      packageId: 'dlc%3Adaoyuan.cloud_guest',
      version: '1.2.0',
      entryId,
    }, harness.value);

    expect(result).not.toBeNull();
    expect(harness.loadVerified).toHaveBeenCalledWith(
      harness.snapshot,
      'dlc:daoyuan.cloud_guest',
      '1.2.0',
      harness.fetchReleaseDocumentBytes,
    );
    const decoded = workshopModalAssetCodecV4.decode(result!.asset).data;
    expect(decoded.document.displayName).toBe('云海访客');
    expect(decoded).not.toHaveProperty('entries');
  });

  it('backfills dimensions only for images matching a verified release asset URL', async () => {
    const harness = dependencies({ type: 'character', defaultEnabled: true, content: document });
    const result = await loadWorkshopModalEntryWithDependencies({
      packageId: 'dlc%3Adaoyuan.cloud_guest',
      version: '1.2.0',
      entryId,
    }, harness.value);

    const images = workshopModalAssetCodecV4.decode(result!.asset).data.document.images;
    expect(images[0]).toMatchObject({
      url: workshopModalTestIds.imageUrl,
      width: 800,
      height: 1200,
    });
    expect(images[1]).toMatchObject({ url: workshopModalTestIds.alternateImageUrl });
    expect(images[1]).not.toHaveProperty('width');
  });

  it('fails closed for invalid, missing, and Regex entry targets', async () => {
    const invalid = dependencies({ type: 'character', defaultEnabled: true, content: document });
    await expect(loadWorkshopModalEntryWithDependencies({
      packageId: 'not-a-package', version: '1.2.0', entryId,
    }, invalid.value)).resolves.toBeNull();
    expect(invalid.loadVerified).not.toHaveBeenCalled();

    const missing = dependencies(undefined);
    await expect(loadWorkshopModalEntryWithDependencies({
      packageId: 'dlc:daoyuan.cloud_guest', version: '1.2.0', entryId,
    }, missing.value)).resolves.toBeNull();

    const regex = dependencies({ type: 'regex', defaultEnabled: true, content: {} });
    await expect(loadWorkshopModalEntryWithDependencies({
      packageId: 'dlc:daoyuan.cloud_guest', version: '1.2.0', entryId,
    }, regex.value)).resolves.toBeNull();
  });

  it('maps known package/release misses to 404 without hiding integrity failures', async () => {
    const notFound = dependencies(undefined, vi.fn().mockRejectedValue(
      new WorkshopRegistryError('PACKAGE_NOT_FOUND', 'missing'),
    ));
    await expect(loadWorkshopModalEntryWithDependencies({
      packageId: 'dlc:daoyuan.cloud_guest', version: '1.2.0', entryId,
    }, notFound.value)).resolves.toBeNull();

    const integrityError = new Error('verified bytes mismatch');
    const corrupt = dependencies(undefined, vi.fn().mockRejectedValue(integrityError));
    await expect(loadWorkshopModalEntryWithDependencies({
      packageId: 'dlc:daoyuan.cloud_guest', version: '1.2.0', entryId,
    }, corrupt.value)).rejects.toBe(integrityError);
  });
});
