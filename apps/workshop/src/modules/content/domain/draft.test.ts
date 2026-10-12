import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { authoringDraftCodec } from './draft';

const entryId = 'entry_3fa85f64-5717-7462-b3fc-2c963f66afa6';
const regexId = '3fa85f64-5717-4562-b3fc-2c963f66afa6';

/**
 * Frozen bytes of the release-revision v1 Draft writer: the shipped aggregate
 * persistence shape before opening presets existed. The entry body mirrors the
 * shipped draftRegexEntrySchemaV1 key set exactly (strict objects).
 */
const frozenAuthoringDraftV1 = `{"schemaVersion":1,"data":{"version":"1.0.0","displayName":"示例 MOD","summary":"一个用于夹具的最小 MOD","tags":["story"],"dependencies":{},"conflicts":{},"entries":{"${entryId}":{"type":"regex","content":{"id":"${regexId}","scriptName":"示例正则","disabled":false,"runOnEdit":true,"findRegex":"/门派/(.*)/","trimStrings":[],"replaceString":"$1","placement":[1],"substituteRegex":0,"minDepth":null,"maxDepth":0,"markdownOnly":false,"promptOnly":true}}},"ordering":{"worldbookOrder":[],"regexOrder":["${entryId}"],"styleOrder":[]},"readme":null,"styles":{},"assets":{}}}`;

/** Frozen bytes of the current v2 writer for the same Draft content. */
const frozenAuthoringDraftV2 = `{"schemaVersion":2,"data":{"version":"1.0.0","displayName":"示例 MOD","summary":"一个用于夹具的最小 MOD","tags":["story"],"dependencies":{},"conflicts":{},"entries":{"${entryId}":{"type":"regex","content":{"id":"${regexId}","scriptName":"示例正则","disabled":false,"runOnEdit":true,"findRegex":"/门派/(.*)/","trimStrings":[],"replaceString":"$1","placement":[1],"substituteRegex":0,"minDepth":null,"maxDepth":0,"markdownOnly":false,"promptOnly":true}}},"ordering":{"worldbookOrder":[],"regexOrder":["${entryId}"],"styleOrder":[],"openingPresetOrder":[]},"openingPresets":{},"readme":null,"styles":{},"assets":{}}}`;

describe('authoring draft aggregate persistence codec', () => {
  it('migrates shipped frozen v1 draft bytes to the v2 reader shape', () => {
    const decoded = decodeFrozenBytes(authoringDraftCodec, frozenAuthoringDraftV1);

    expect(decoded.schemaVersion).toBe(2);
    // The v1 → v2 migration normalizes the additive preset collection to empty.
    expect(decoded.data.openingPresets).toEqual({});
    expect(decoded.data.ordering.openingPresetOrder).toEqual([]);
    // Pre-existing draft content survives the migration unchanged.
    expect(decoded.data.ordering.regexOrder).toEqual([entryId]);
    expect(decoded.data.entries[entryId]?.content).toMatchObject({
      id: regexId,
      placement: [1],
      promptOnly: true,
    });
  });

  it('reads current frozen v2 draft bytes without reinterpreting them', () => {
    const decoded = decodeFrozenBytes(authoringDraftCodec, frozenAuthoringDraftV2);

    expect(decoded.schemaVersion).toBe(2);
    expect(decoded.data.openingPresets).toEqual({});
    expect(decoded.data.ordering.openingPresetOrder).toEqual([]);
    expect(decoded.data.version).toBe('1.0.0');
  });

  it('fails closed on a future draft envelope version', () => {
    expect(authoringDraftCodec.safeDecode({
      ...decodeFrozenBytes(authoringDraftCodec, frozenAuthoringDraftV2),
      schemaVersion: 3,
    }).success).toBe(false);
  });
});
