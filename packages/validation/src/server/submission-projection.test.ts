import { describe, expect, it } from 'vitest';

import { WORKSHOP_DYMOD_COVER_ASSET_PATH } from '@daoyuan/domain/dymod/release-root-policy';
import {
  createValidationAssetSourcesForDraft,
  createValidValidationDraftWithAssets,
  createValidStoredValidationSnapshot,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

import { projectValidatedSnapshotToSubmissionContent } from './submission-projection';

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

    const projection = projectValidatedSnapshotToSubmissionContent(snapshot);
    expect(projection.success).toBe(true);
    if (projection.success) expect(projection.data.assets).toEqual({});
  });

  it('retains the package cover without requiring a content reference', () => {
    const { draft, snapshot } = snapshotWithAssets([WORKSHOP_DYMOD_COVER_ASSET_PATH]);
    const [coverAssetId] = Object.keys(draft.assets);
    if (coverAssetId === undefined) throw new Error('Expected cover fixture asset');

    const projection = projectValidatedSnapshotToSubmissionContent(snapshot);
    expect(projection.success).toBe(true);
    if (projection.success) {
      expect(Object.keys(projection.data.assets)).toEqual([coverAssetId]);
      expect(projection.data.assets[coverAssetId]).toMatchObject({
        path: WORKSHOP_DYMOD_COVER_ASSET_PATH,
        blobId: draft.assets[coverAssetId]?.blobId,
      });
    }
  });
});
