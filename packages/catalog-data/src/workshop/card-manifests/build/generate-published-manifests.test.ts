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
} from './generate-published-manifests';

const EXPECTED_PUBLICATIONS = {
  '4.9.0': {
    catalogVersion: 'v49',
    componentCount: 5,
    entryCount: 279,
    cardManifestHash: 'sha256:0e01701f252d284434af167a12b20cdf51a81e7e8c7885a0ea6fad455dce7de4',
    sourceContentHash: 'sha256:2f4cfd3c16aa111b7e83f86f1247b327105b5303e57b147155839808853489ff',
  },
  '5.0.0': {
    catalogVersion: 'v50',
    componentCount: 6,
    entryCount: 294,
    cardManifestHash: 'sha256:c69bf73ebb6c58e37d9965cec53ae0ce26e8285b1051d39f471a48db86f82f64',
    sourceContentHash: 'sha256:414afc0f3e12d99e17833943147d2da32b0858b59a4dbf4fa9d4d59d267a65d7',
  },
  '5.1.0': {
    catalogVersion: 'v51',
    componentCount: 6,
    entryCount: 294,
    cardManifestHash: 'sha256:c09dccb2936192775c757d25c848348a5a7e1ace39d5d0a6c0c4e5fd2bd13306',
    sourceContentHash: 'sha256:9d84fb9d8fd8104710cc2cb7d0b4084846dd2f3bd3cbe9f2b196bcb2cb075065',
  },
  '5.2.0': {
    catalogVersion: 'v52',
    componentCount: 7,
    entryCount: 324,
    cardManifestHash: 'sha256:553043727334329451d126aaa885154069b3cbd8564d0558808f0fc778d5db2b',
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
