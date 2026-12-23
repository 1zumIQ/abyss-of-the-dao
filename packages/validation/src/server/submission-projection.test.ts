import { describe, expect, it } from 'vitest';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import {
  createValidationAssetSourcesForDraft,
  createValidValidationDraftWithAssets,
  createValidStoredValidationSnapshot,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

import { encodeSubmissionCandidate } from './submission-projection';

function snapshotWithAssets(paths: readonly string[]) {
  const draft = createValidValidationDraftWithAssets(paths, '.hero { color: white; }');
  return {
    draft,
    snapshot: createValidStoredValidationSnapshot({
      draft,
      assetSources: createValidationAssetSourcesForDraft(draft),
    }),
  };
}

describe('validated snapshot submission projection', () => {
  it('excludes unused assets from immutable submission content', () => {
    const { snapshot } = snapshotWithAssets(['assets/snow.webp']);

    expect(encodeSubmissionCandidate(snapshot)).toMatchObject({ data: { assets: {} }, assetIds: [] });
  });

  it('retains the package cover without requiring a content reference', () => {
    const { draft, snapshot } = snapshotWithAssets([WORKSHOP_DYMOD_COVER_ASSET_PATH]);
    const [coverAssetId] = Object.keys(draft.assets);
    if (coverAssetId === undefined) throw new Error('Expected cover fixture asset');

    const candidate = encodeSubmissionCandidate(snapshot);
    expect(candidate?.assetIds).toEqual([coverAssetId]);
    expect(candidate?.data.assets[coverAssetId]).toMatchObject({
      path: WORKSHOP_DYMOD_COVER_ASSET_PATH,
      blobId: draft.assets[coverAssetId]?.blobId,
    });
  });

  it('has no candidate for a snapshot whose content names a missing image', () => {
    const { draft } = snapshotWithAssets([]);

    expect(encodeSubmissionCandidate(createValidStoredValidationSnapshot({
      draft: { ...draft, readme: '![Snow](assets/missing.webp)' },
    }))).toBeNull();
  });
});
