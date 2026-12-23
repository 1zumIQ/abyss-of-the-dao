import { describe, expect, it, vi } from 'vitest';

import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';

import {
  createWorkshopModalTestDocument,
  workshopModalTestIds,
} from '@daoyuan/registry/testing/modal-asset-fixture';
import { decodeRegistryIndexWire, encodeRegistryIndexWireAt, identifyRegistryIndex, RegistryIndexSchemaVersion, registryIndexWireSchemaV3 } from '@daoyuan/domain/registry/snapshot';
import { registryOpeningDirectoryPathnameV1 } from '@daoyuan/domain/registry/authority';
import { identifyReleaseDocument, releaseDocumentWireSchemaV2 } from '@daoyuan/domain/registry/release-document';
import { createSignedChain, contentBaseUrl as signedContentBaseUrl } from '../../testing/signed-snapshot';
import { createMaterializedRegistryReader } from './materialized/registry-reader';
import { loadVerifiedMaterializedReleaseDocument } from './materialized/release-document';
import { registrySnapshotDescriptorWireSchemaV1 } from '@daoyuan/domain/registry/authority';
import { WorkshopRegistryError } from '@daoyuan/registry/domain/errors';
import {
  decodeWorkshopPreviewRouteParams,
  type WorkshopModalEntryRouteParams,
} from '@daoyuan/registry/domain/preview-route';
import {
  loadWorkshopModalEntryWithDependencies as loadValidatedModalEntry,
  type WorkshopModalEntryDependencies,
} from './modal-entry';

/** Decodes the route as the preview route does before it reads the entry. */
function loadWorkshopModalEntryWithDependencies(
  params: WorkshopModalEntryRouteParams,
  dependencies: WorkshopModalEntryDependencies,
) {
  const identity = decodeWorkshopPreviewRouteParams(params);
  if (!identity) throw new TypeError('Test route parameters must be valid');
  return loadValidatedModalEntry(identity, dependencies);
}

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
  const releaseDocuments = { reuse: vi.fn() };
  const verifiedLoader = loadVerified ?? vi.fn().mockResolvedValue({
    document: { entries: { [entryId]: entry }, assets: releaseAssets },
  });
  return {
    snapshot,
    fetchReleaseDocumentBytes,
    releaseDocuments,
    loadVerified: verifiedLoader,
    value: {
      now: () => Date.parse('2026-07-21T00:00:00Z'),
      loadSnapshot: vi.fn(async () => snapshot),
      getRuntime: vi.fn(() => ({ fetchReleaseDocumentBytes, releaseDocuments })),
      loadVerified: verifiedLoader,
    } as unknown as WorkshopModalEntryDependencies,
  };
}

describe('Workshop modal entry projection', () => {
  it('rejects yanked or withdrawn content and expired snapshots before loading any entry bytes', async () => {
    for (const kind of ['yanked', 'withdrawn', 'expired'] as const) {
      const harness = dependencies(undefined, vi.fn(loadVerifiedMaterializedReleaseDocument));
      const original = harness.snapshot;
      const altered = kind === 'expired' ? original : {
        ...original,
        index: decodeRegistryIndexWire(encodeRegistryIndexWireAt(RegistryIndexSchemaVersion, { ...original.index, packages: original.index.packages.map(pkg => kind === 'withdrawn' || pkg.availability === 'withdrawn'
          ? { packageId: pkg.packageId, availability: 'withdrawn' as const, releases: pkg.releases.map(release => ({ version: release.version, artifact: { sha256: release.artifact.sha256 }, dependencies: release.dependencies, conflicts: release.conflicts })) }
          : { ...pkg, releases: pkg.releases.map(release => ({ ...release, availability: 'yanked' as const })) }) })),
      };
      const value = { ...harness.value, now: () => Date.parse(kind === 'expired' ? '2026-07-28T00:00:00Z' : '2026-07-21T00:00:00Z'), loadSnapshot: async () => altered };
      const result = loadWorkshopModalEntryWithDependencies({ packageId: 'dlc:daoyuan.cloud_guest', version: '1.2.0', entryId }, value);
      if (kind === 'expired') await expect(result).rejects.toMatchObject({ code: 'REGISTRY_SNAPSHOT_EXPIRED' });
      else await expect(result).resolves.toBeNull();
      expect(harness.fetchReleaseDocumentBytes).not.toHaveBeenCalled();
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
      'available',
      harness.releaseDocuments,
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
    // The route refuses an invalid identity before any reader runs.
    expect(decodeWorkshopPreviewRouteParams({ packageId: 'not-a-package', version: '1.2.0', entryId })).toBeNull();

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

  describe('with the verified snapshot owner', () => {
    const packageId = 'dlc:daoyuan.cloud_guest';
    const version = '1.2.0';
    const entryIds = [
      'entry_018f0000-0000-7000-8000-000000000011',
      'entry_018f0000-0000-7000-8000-000000000012',
      'entry_018f0000-0000-7000-8000-000000000013',
      'entry_018f0000-0000-7000-8000-000000000014',
    ] as const;
    const entryTypes = ['character', 'character', 'worldbook', 'worldbook'] as const;
    const documentPath = `packages/018f0000-0000-7000-8000-000000000001/releases/${version}/release-document.json`;

    async function publication(
      generation: string,
      availability: 'available' | 'yanked' = 'available',
      signingKeyPair?: CryptoKeyPair,
    ) {
      const releaseDocument = releaseDocumentWireSchemaV2.parse({
        schemaVersion: 2,
        package: { type: 'dlc', id: packageId, name: 'daoyuan.cloud_guest', version, displayName: '云海访客' },
        summary: 'Four entries of one release', tags: [],
        artifact: { sha256: 'a'.repeat(64), byteLength: 1024, mediaType: 'application/vnd.daoyuan.dymod+zip' },
        dependencies: { 'daoyuan.core': '^5.2.0' }, conflicts: {},
        entries: Object.fromEntries(entryIds.map((id, index) => [id, {
          type: entryTypes[index], defaultEnabled: true,
          content: { ...document, displayName: `Entry ${index}`, images: [] },
        }])),
        ordering: { worldbookOrder: [...entryIds], regexOrder: [], styleOrder: [], openingPresetOrder: [] },
        openingPresets: {}, readme: '', styles: {}, assets: {},
      });
      const documentIdentity = await identifyReleaseDocument(releaseDocument);
      const index = registryIndexWireSchemaV3.parse({
        schemaVersion: 3, cardManifests: [],
        openingDirectory: { pathname: registryOpeningDirectoryPathnameV1('b'.repeat(64)), sha256: 'b'.repeat(64), byteLength: 128 },
        packages: [{ packageId, type: 'dlc', publisher: null, availability: 'available', releases: [{
          version, displayName: releaseDocument.package.displayName, summary: releaseDocument.summary, tags: [],
          publishedAt: '2026-07-20T00:00:00.000Z', availability, artifact: releaseDocument.artifact,
          dependencies: releaseDocument.dependencies, conflicts: {}, thumbnail: null,
          counts: { dependencies: 1, conflicts: 0, worldbookEntries: 2, characterEntries: 2, regexEntries: 0, styles: 0, assets: 0, openingPresets: 0 },
          releaseDocument: { pathname: documentPath, sha256: documentIdentity.sha256, byteLength: documentIdentity.byteLength, mediaType: 'application/json' },
        }] }],
      });
      const chain = await createSignedChain({ generation }, (await identifyRegistryIndex(index)).bytes, signingKeyPair);
      return { chain, documentBytes: documentIdentity.bytes };
    }

    async function harness(generations: readonly Awaited<ReturnType<typeof publication>>[]) {
      let current = generations[0]!;
      let corruptNextDocument = false;
      const documentUrl = `${signedContentBaseUrl}${documentPath}`;
      const fetchReleaseDocumentBytes = vi.fn(async (url: string) => {
        if (url !== documentUrl) throw new Error('unexpected source');
        if (corruptNextDocument) {
          corruptNextDocument = false;
          const corrupt = Uint8Array.from(current.documentBytes);
          corrupt[corrupt.length - 2] ^= 1;
          return corrupt;
        }
        return Uint8Array.from(current.documentBytes);
      });
      const loadSnapshot = createMaterializedRegistryReader({
        readCurrentPointer: async () => current.chain.descriptorBytes,
        fetchImmutableBytes: async (url) => {
          const match = generations.find(({ chain }) => chain.indexUrl === url);
          if (!match) throw new Error('unexpected source');
          return match.chain.indexBytes;
        },
        builtInTrustRoot: {
          trustDomain: 'preview',
          contentBaseUrl: signedContentBaseUrl,
          keys: [{ keyId: current.chain.descriptor.signature.keyId, rawPublicKey: current.chain.rawPublicKey }],
        },
      });
      const value: WorkshopModalEntryDependencies = {
        now: () => Date.parse('2026-07-21T00:00:00Z'),
        loadSnapshot,
        getRuntime: () => ({ fetchReleaseDocumentBytes, releaseDocuments: loadSnapshot.releaseDocuments }),
        loadVerified: loadVerifiedMaterializedReleaseDocument,
      };
      const open = (entryId: string) => loadWorkshopModalEntryWithDependencies({ packageId, version, entryId }, value);
      return {
        open,
        fetchReleaseDocumentBytes,
        select: (index: number) => { current = generations[index]!; },
        corruptNextDocument: () => { corruptNextDocument = true; },
      };
    }

    it('reads and verifies the release once for four entries of one snapshot', async () => {
      const preview = await harness([await publication('42')]);
      const entries = [];
      for (const entryId of entryIds) entries.push(await preview.open(entryId));
      expect(preview.fetchReleaseDocumentBytes).toHaveBeenCalledOnce();
      expect(entries.map((entry) => workshopModalAssetCodecV4.decode(entry!.asset).data))
        .toEqual(entryIds.map((entryId, index) => expect.objectContaining({
          entryId, entryType: entryTypes[index], document: expect.objectContaining({ displayName: `Entry ${index}` }),
        })));
      // A wrong entry of the warm release is still missing.
      await expect(preview.open('entry_018f0000-0000-7000-8000-000000000099')).resolves.toBeNull();
      expect(preview.fetchReleaseDocumentBytes).toHaveBeenCalledOnce();
    });

    it('verifies again under a new snapshot and refuses a release it no longer admits', async () => {
      const first = await publication('42');
      const { keyPair } = first.chain;
      const preview = await harness([first, await publication('43', 'available', keyPair), await publication('44', 'yanked', keyPair)]);
      await preview.open(entryIds[0]);
      preview.select(1);
      await expect(preview.open(entryIds[1])).resolves.not.toBeNull();
      expect(preview.fetchReleaseDocumentBytes).toHaveBeenCalledTimes(2);
      preview.select(2);
      await expect(preview.open(entryIds[2])).resolves.toBeNull();
      expect(preview.fetchReleaseDocumentBytes).toHaveBeenCalledTimes(2);
    });

    it('keeps no failed verification and recovers on the next lookup', async () => {
      const preview = await harness([await publication('42')]);
      preview.corruptNextDocument();
      await expect(preview.open(entryIds[0])).rejects.toMatchObject({ code: 'MATERIALIZED_RELEASE_DOCUMENT_READ_FAILED' });
      await expect(preview.open(entryIds[0])).resolves.not.toBeNull();
      await expect(preview.open(entryIds[1])).resolves.not.toBeNull();
      expect(preview.fetchReleaseDocumentBytes).toHaveBeenCalledTimes(2);
    });
  });
});
