import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  submissionContentCodec,
  submissionReviewQueueSummaryCodec,
} from './submission-content';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a0b';
const regexId = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const publisherId = `pub_v1_${'b'.repeat(32)}`;
const modPackageId = `mod:${publisherId}.snow`;

/**
 * Frozen bytes of the SubmissionContent writers. The v1 envelope mirrors the
 * release-revision key set exactly (before opening presets existed); the v2
 * envelope mirrors the current writer with the additive preset collection.
 */
const regexEntryJson = `{"id":"${regexId}","scriptName":"示例正则","disabled":false,"runOnEdit":true,"findRegex":"/门派/(.*)/","trimStrings":[],"replaceString":"$1","placement":[1],"substituteRegex":0,"minDepth":null,"maxDepth":0,"markdownOnly":false,"promptOnly":true}`;
const submissionContentSharedJson = `"package":{"type":"mod","id":"${modPackageId}","name":"${publisherId}.snow","version":"1.0.0","displayName":"示例 MOD","publisherId":"${publisherId}"},"summary":"一个用于夹具的最小 MOD","tags":["story"],"dependencies":{"daoyuan.core":"^1.0.0"},"conflicts":{},"entries":{"${entryId}":{"type":"regex","content":${regexEntryJson}}}`;
const frozenSubmissionContentV1 = `{"schemaVersion":1,"data":{${submissionContentSharedJson},"ordering":{"worldbookOrder":[],"regexOrder":["${entryId}"],"styleOrder":[]},"readme":null,"styles":{},"assets":{}}}`;
const frozenSubmissionContentV2 = `{"schemaVersion":2,"data":{${submissionContentSharedJson},"ordering":{"worldbookOrder":[],"regexOrder":["${entryId}"],"styleOrder":[],"openingPresetOrder":[]},"openingPresets":{},"readme":null,"styles":{},"assets":{}}}`;

/**
 * Frozen bytes of the single-version v1 review queue summary writer.
 */
const frozenReviewQueueSummaryV1 = `{"schemaVersion":1,"data":{"packageId":"${modPackageId}","packageType":"mod","version":"1.0.0","displayName":"示例 MOD"}}`;

describe('submission content persistence codec', () => {
  it('migrates frozen v1 content bytes to the v2 reader shape', () => {
    const decoded = decodeFrozenBytes(submissionContentCodec, frozenSubmissionContentV1);

    expect(decoded.schemaVersion).toBe(2);
    // The v1 → v2 migration normalizes the additive preset collection to empty.
    expect(decoded.data.openingPresets).toEqual({});
    expect(decoded.data.ordering.openingPresetOrder).toEqual([]);
    // Pre-existing content survives the migration unchanged.
    expect(decoded.data.package).toMatchObject({ id: modPackageId, version: '1.0.0' });
    expect(decoded.data.dependencies).toEqual({ 'daoyuan.core': '^1.0.0' });
    expect(decoded.data.ordering.regexOrder).toEqual([entryId]);
    expect(decoded.data.entries[entryId]?.content).toMatchObject({
      id: regexId,
      placement: [1],
      promptOnly: true,
    });
  });

  it('reads frozen v2 content bytes without reinterpreting them', () => {
    const decoded = decodeFrozenBytes(submissionContentCodec, frozenSubmissionContentV2);

    expect(decoded.schemaVersion).toBe(2);
    expect(decoded.data.openingPresets).toEqual({});
    expect(decoded.data.ordering.openingPresetOrder).toEqual([]);
    expect(decoded.data.summary).toBe('一个用于夹具的最小 MOD');
  });

  it('fails closed on a future content envelope version', () => {
    expect(submissionContentCodec.safeDecode({
      ...decodeFrozenBytes(submissionContentCodec, frozenSubmissionContentV2),
      schemaVersion: 3,
    }).success).toBe(false);
  });
});

describe('submission review queue summary persistence codec', () => {
  it('reads frozen v1 summary bytes without reinterpretation', () => {
    const decoded = decodeFrozenBytes(submissionReviewQueueSummaryCodec, frozenReviewQueueSummaryV1);

    expect(decoded.schemaVersion).toBe(1);
    expect(decoded.data).toEqual({
      packageId: modPackageId,
      packageType: 'mod',
      version: '1.0.0',
      displayName: '示例 MOD',
    });
  });

  it('fails closed on a future summary envelope version', () => {
    expect(submissionReviewQueueSummaryCodec.safeDecode({
      ...decodeFrozenBytes(submissionReviewQueueSummaryCodec, frozenReviewQueueSummaryV1),
      schemaVersion: 2,
    }).success).toBe(false);
  });
});
