import { describe, expect, it } from 'vitest';

import {
  isPublishedCardCoreVersion,
  loadPublishedCardManifestPresentationSnapshot,
  loadPublishedCardManifestSnapshot,
  publishedCardCoreVersions,
} from '@daoyuan/catalog-data/workshop-card-manifests';

import {
  assertPublishedCardManifestModulesCurrent,
  buildReviewedCardManifestEnvelope,
  buildReviewedCardManifestExactNameIndex,
} from './generate-published-manifests';

const MANIFEST_MATERIALIZATION_TIMEOUT_MS = 300_000;

const EXPECTED_PUBLICATIONS = {
  '4.9.0': {
    catalogVersion: 'v49',
    componentCount: 5,
    entryCount: 279,
    cardManifestHash: 'sha256:907147195892e26d6fd8056ef47648af645015cfa9c02c6fb4013d44c2d937db',
    sourceContentHash: 'sha256:2f4cfd3c16aa111b7e83f86f1247b327105b5303e57b147155839808853489ff',
  },
  '5.0.0': {
    catalogVersion: 'v50',
    componentCount: 6,
    entryCount: 294,
    cardManifestHash: 'sha256:846da859c548c7a5e8e04089f7ff005eddbacfa07b41c407c3828373151d1705',
    sourceContentHash: 'sha256:414afc0f3e12d99e17833943147d2da32b0858b59a4dbf4fa9d4d59d267a65d7',
  },
  '5.1.0': {
    catalogVersion: 'v51',
    componentCount: 6,
    entryCount: 294,
    cardManifestHash: 'sha256:7c2a3b83f17f1e1e38474c9556e6b9144a87b1b2775ff6991ee290565af9ff4b',
    sourceContentHash: 'sha256:9d84fb9d8fd8104710cc2cb7d0b4084846dd2f3bd3cbe9f2b196bcb2cb075065',
  },
  '5.2.0': {
    catalogVersion: 'v52',
    componentCount: 7,
    entryCount: 324,
    cardManifestHash: 'sha256:e5b098fceae813206c06fc5a62738013b8a0d439d90c29f42de8eecedaa675c5',
    sourceContentHash: 'sha256:0122ff47543ad0ce9cfb9c098a269a286399a287811f9543266462edb04b7066',
  },
} as const;

describe('published built-in CardManifests', () => {
  it('keeps every checked-in projection synchronized with reviewed facts and source.json', () => {
    expect(assertPublishedCardManifestModulesCurrent).not.toThrow();
  }, MANIFEST_MATERIALIZATION_TIMEOUT_MS);

  it('publishes all and only the four exact registered core versions', () => {
    expect(publishedCardCoreVersions).toEqual(Object.keys(EXPECTED_PUBLICATIONS));
    for (const coreVersion of publishedCardCoreVersions) {
      expect(isPublishedCardCoreVersion(coreVersion)).toBe(true);
    }
    expect(isPublishedCardCoreVersion('5.2')).toBe(false);
    expect(isPublishedCardCoreVersion('v52')).toBe(false);
    expect(isPublishedCardCoreVersion('5.3.0')).toBe(false);
  });

  it('publishes one conflict-free exact formal name per reviewed core', () => {
    const index = buildReviewedCardManifestExactNameIndex();

    expect(index.entries).toEqual([
      { coreVersion: '4.9.0', kind: 'formal', name: '《道渊》4.9版本' },
      { coreVersion: '5.0.0', kind: 'formal', name: '《道渊》v5.0' },
      { coreVersion: '5.1.0', kind: 'formal', name: '《道渊》v5.1' },
      { coreVersion: '5.2.0', kind: 'formal', name: '《道渊》v5.2' },
    ]);
  }, MANIFEST_MATERIALIZATION_TIMEOUT_MS);

  it.each(Object.entries(EXPECTED_PUBLICATIONS))(
    'loads immutable, full-coverage core %s with a locked manifest hash',
    async (coreVersion, expected) => {
      const [snapshot, presentationSnapshot] = await Promise.all([
        loadPublishedCardManifestSnapshot(coreVersion),
        loadPublishedCardManifestPresentationSnapshot(coreVersion),
      ]);
      const rebuilt = buildReviewedCardManifestEnvelope(expected.catalogVersion);

      expect(snapshot.cardManifestHash).toBe(expected.cardManifestHash);
      expect(snapshot.manifest.source).toMatchObject({
        catalogVersion: expected.catalogVersion,
        aliases: [],
        contentHash: expected.sourceContentHash,
      });
      expect(snapshot.manifest.components).toHaveLength(expected.componentCount);
      expect(snapshot.manifest.entries).toHaveLength(expected.entryCount);
      expect(snapshot.manifest.entries.every(({ sourceBinding }) => (
        /^sha256:[0-9a-f]{64}$/u.test(
          sourceBinding.tavernObservableHash ?? '',
        )
      ))).toBe(true);
      expect(snapshot.manifest).toEqual(rebuilt.data);
      expect(Object.isFrozen(snapshot.manifest)).toBe(true);
      expect(Object.isFrozen(snapshot.manifest.entries)).toBe(true);
      expect(presentationSnapshot.cardManifestHash).toBe(expected.cardManifestHash);
      expect(presentationSnapshot.presentation).toMatchObject({
        coreVersion,
        sourceContentHash: expected.sourceContentHash,
      });
      expect(presentationSnapshot.presentation.entries).toHaveLength(expected.entryCount);
      expect(presentationSnapshot.presentation.entries.every((entry) => (
        entry.managementPath.length > 0
        && (entry.safePreview === null || entry.safePreview.length <= 280)
      ))).toBe(true);
      expect(presentationSnapshot.presentation.entries.some(
        ({ safePreview }) => safePreview !== null,
      )).toBe(true);
      expect(Object.isFrozen(presentationSnapshot.presentation)).toBe(true);
    },
  );
});
