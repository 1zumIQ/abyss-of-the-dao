import { describe, expect, it, vi } from 'vitest';

import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';

import {
  createWorkshopModalTestDocument,
  workshopModalTestIds,
} from '@daoyuan/registry/testing/modal-asset-fixture';
import { decodeRegistryIndexWire, encodeRegistryIndexWire } from '@daoyuan/domain/registry/snapshot';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import { WorkshopRegistryError } from '@daoyuan/registry/domain/errors';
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
  const snapshot = {
    index: decodeRegistryIndexWire({ schemaVersion: 3, cardManifests: [], openingDirectory: { pathname: `workshop-static/registry/v1/opening-directories/${"c".repeat(64)}.json`, sha256: "c".repeat(64), byteLength: 128 }, packages: [{
      packageId: 'dlc:daoyuan.cloud_guest', type: 'dlc', publisher: null, availability: 'available', releases: [{
        version: '1.2.0', availability: 'available', displayName: '云海访客', summary: 'fixture', tags: [], publishedAt: '2026-07-20T00:00:00Z',
        counts: { dependencies: 1, conflicts: 0, worldbookEntries: 0, characterEntries: 1, regexEntries: 0, styles: 0, assets: 0, openingPresets: 0 },
        dependencies: { 'daoyuan.core': '^5.2.0' }, conflicts: {}, thumbnail: null,
        releaseDocument: { pathname: 'packages/018f0000-0000-7000-8000-000000000001/releases/1.2.0/release-document.json', sha256: 'a'.repeat(64), byteLength: 512, mediaType: 'application/json' },
        artifact: { sha256: 'b'.repeat(64), byteLength: 1024, mediaType: 'application/vnd.daoyuan.dymod+zip' },
      }],
    }] }),
    descriptor: registrySnapshotDescriptorWireSchemaV1.parse({ schemaVersion: 1, trustDomain: 'preview', generation: '1',
      createdAt: '2026-07-20T00:00:00Z', expiresAt: '2026-07-27T00:00:00Z', contentBaseUrl,
      indexPath: `workshop-static/registry/v1/indexes/${'a'.repeat(64)}.json`, indexSha256: 'a'.repeat(64), indexByteLength: 512,
      signature: { algorithm: 'Ed25519', keyId: 'fixture', value: 'A'.repeat(86) },
    }),
  };
  const fetchReleaseDocumentBytes = vi.fn();
  const verifiedLoader = loadVerified ?? vi.fn().mockResolvedValue({
    document: { entries: { [entryId]: entry }, assets: releaseAssets },
  });
  return {
    snapshot,
    fetchReleaseDocumentBytes,
    loadVerified: verifiedLoader,
    value: {
      now: () => Date.parse('2026-07-21T00:00:00Z'),
      loadSnapshot: vi.fn(async () => snapshot),
      getRuntime: vi.fn(() => ({ loadSnapshot: vi.fn(), fetchReleaseDocumentBytes })),
      loadVerified: verifiedLoader,
    } as unknown as WorkshopModalEntryDependencies,
  };
}

describe('Workshop modal entry projection', () => {
  it('rejects yanked or withdrawn content and expired snapshots before loading any entry bytes', async () => {
    for (const kind of ['yanked', 'withdrawn', 'expired'] as const) {
      const harness = dependencies({ type: 'character', defaultEnabled: true, content: document });
      const original = harness.snapshot;
      const altered = kind === 'expired' ? original : {
        ...original,
        index: decodeRegistryIndexWire(encodeRegistryIndexWire({ ...original.index, packages: original.index.packages.map(pkg => kind === 'withdrawn' || pkg.availability === 'withdrawn'
          ? { packageId: pkg.packageId, availability: 'withdrawn' as const, releases: pkg.releases.map(release => ({ version: release.version, artifact: { sha256: release.artifact.sha256 }, dependencies: release.dependencies, conflicts: release.conflicts })) }
          : { ...pkg, releases: pkg.releases.map(release => ({ ...release, availability: 'yanked' as const })) }) })),
      };
      const value = { ...harness.value, now: () => Date.parse(kind === 'expired' ? '2026-07-28T00:00:00Z' : '2026-07-21T00:00:00Z'), loadSnapshot: async () => altered };
      const result = loadWorkshopModalEntryWithDependencies({ packageId: 'dlc:daoyuan.cloud_guest', version: '1.2.0', entryId }, value);
      if (kind === 'expired') await expect(result).rejects.toMatchObject({ code: 'REGISTRY_SNAPSHOT_EXPIRED' });
      else await expect(result).resolves.toBeNull();
      expect(harness.loadVerified).not.toHaveBeenCalled();
    }
  });

  it('reads one fixed snapshot and encodes only the exact character entry', async () => {
    const harness = dependencies({
      type: 'character', defaultEnabled: true,
      content: { ...document, injection: { beautyRankings: false } },
    });
    const result = await loadWorkshopModalEntryWithDependencies({
      packageId: 'dlc%3Adaoyuan.cloud_guest',
      version: '1.2.0',
      entryId,
    }, harness.value);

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

  it('fails closed for invalid, missing, Regex and replacement entry targets', async () => {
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

    // A character replacement has no body of its own, so no ModalAsset.
    const replacement = dependencies({
      type: 'character',
      operation: 'replace',
      target: { packageId: 'dlc:daoyuan.cloud_host', entryId: 'entry_018f0000-0000-7000-8000-000000000009' },
      patch: [{ op: 'replace', path: '/worldbook/content', value: 'patched' }],
    });
    await expect(loadWorkshopModalEntryWithDependencies({
      packageId: 'dlc:daoyuan.cloud_guest', version: '1.2.0', entryId,
    }, replacement.value)).resolves.toBeNull();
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
