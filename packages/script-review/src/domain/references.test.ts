import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';
import { describe, expect, it } from 'vitest';

import { SCRIPT_REVIEW_TAVERN_HELPER, scriptReviewReferenceManifestCodec } from './references';

// Literal v1 bytes: decoding them proves uploaded snapshots stay readable.
const frozenManifestV1 = '{"schemaVersion":1,"data":{"skill":"tavern-helper","revision":"e71c990607f6c92127151b1f8dad6c79fa03966e","packageVersion":"4.11.3","resources":["src/index.ts","@types/function/variables.d.ts"]}}';

describe('Script Review reference snapshot manifest', () => {
  it('decodes frozen v1 manifest bytes of the pinned Tavern Helper revision', () => {
    expect(decodeFrozenBytes(scriptReviewReferenceManifestCodec, frozenManifestV1).data).toEqual({
      skill: SCRIPT_REVIEW_TAVERN_HELPER.skill,
      revision: SCRIPT_REVIEW_TAVERN_HELPER.revision,
      packageVersion: SCRIPT_REVIEW_TAVERN_HELPER.packageVersion,
      resources: ['src/index.ts', '@types/function/variables.d.ts'],
    });
  });

  it('round-trips, strips unknown fields and fails closed on a future version or a broken manifest', () => {
    const { data } = decodeFrozenBytes(scriptReviewReferenceManifestCodec, frozenManifestV1);
    expect(scriptReviewReferenceManifestCodec.decode(scriptReviewReferenceManifestCodec.encode(data)).data).toEqual(data);
    expect(scriptReviewReferenceManifestCodec.decode({ schemaVersion: 1, data: { ...data, uploadedBy: 'x' } }).data)
      .toEqual(data);
    const { resources: _resources, ...withoutResources } = data;
    for (const broken of [
      { ...data, revision: 'main' },
      { ...data, skill: 'other' },
      { ...data, resources: [] },
      withoutResources,
    ]) {
      expect(scriptReviewReferenceManifestCodec.safeDecode({ schemaVersion: 1, data: broken }).success).toBe(false);
    }
    expect(scriptReviewReferenceManifestCodec.safeDecode({ schemaVersion: 2, data }).success).toBe(false);
  });
});
