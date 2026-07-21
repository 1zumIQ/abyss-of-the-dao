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

const EXPECTED_PUBLICATIONS = {
  '4.9.0': {
    catalogVersion: 'v49',
    componentCount: 5,
    entryCount: 279,
    cardManifestHash: 'sha256:8ea2ef6a3a6c8e71c94a7ccaad52e38c95d1f57c1c09dd7a878f5b96d4d72482',
    sourceContentHash: 'sha256:2f4cfd3c16aa111b7e83f86f1247b327105b5303e57b147155839808853489ff',
  },
  '5.0.0': {
    catalogVersion: 'v50',
    componentCount: 6,
    entryCount: 294,
    cardManifestHash: 'sha256:13d9673d3f35a84f9b5f1c34878fd84b34c5d122a50c34d41832e1b07c266121',
    sourceContentHash: 'sha256:414afc0f3e12d99e17833943147d2da32b0858b59a4dbf4fa9d4d59d267a65d7',
  },
  '5.1.0': {
    catalogVersion: 'v51',
    componentCount: 6,
    entryCount: 294,
    cardManifestHash: 'sha256:3e9257f2474244df7f0adfc1b05fc73cf40fe1eaae88fbebf1fa2eae0fd55c77',
    sourceContentHash: 'sha256:9d84fb9d8fd8104710cc2cb7d0b4084846dd2f3bd3cbe9f2b196bcb2cb075065',
  },
  '5.2.0': {
    catalogVersion: 'v52',
    componentCount: 7,
    entryCount: 324,
    cardManifestHash: 'sha256:a315ace449915f652a4b96128bc45e63f32c5b8f7e7e8c75ad6b416c21f7c2f4',
    sourceContentHash: 'sha256:0122ff47543ad0ce9cfb9c098a269a286399a287811f9543266462edb04b7066',
  },
} as const;

describe('published built-in CardManifests', () => {
  it('keeps every checked-in projection synchronized with reviewed facts and source.json', () => {
    expect(assertPublishedCardManifestModulesCurrent).not.toThrow();
  });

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
  });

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
