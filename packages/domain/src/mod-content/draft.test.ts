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

const scriptEntryId = 'entry_3fa85f64-5717-7462-b3fc-2c963f66afa7';
const scriptEntryJson = `{"type":"script","content":{"name":"示例脚本","enabled":false,"content":"export {}","info":"","button":{"enabled":true,"buttons":[{"name":"运行","visible":true}]},"data":{"mode":"quiet"},"export_with":{"data":true,"button":true}}}`;

describe('authoring draft aggregate persistence codec', () => {
  it('migrates shipped frozen v1 draft bytes to the current v3 reader shape', () => {
    const decoded = decodeFrozenBytes(authoringDraftCodec, frozenAuthoringDraftV1);

    expect(decoded.schemaVersion).toBe(3);
    // The v1 → v2 migration normalizes the additive preset collection to empty.
    expect(decoded.data.openingPresets).toEqual({});
    expect(decoded.data.ordering.openingPresetOrder).toEqual([]);
    expect(decoded.data.ordering.scriptOrder).toEqual([]);
    // Pre-existing draft content survives the migration unchanged.
    expect(decoded.data.ordering.regexOrder).toEqual([entryId]);
    expect(decoded.data.entries[entryId]?.content).toMatchObject({
      id: regexId,
      placement: [1],
      promptOnly: true,
    });
  });

  it('migrates shipped frozen v2 draft bytes with an empty script order', () => {
    const decoded = decodeFrozenBytes(authoringDraftCodec, frozenAuthoringDraftV2);

    expect(decoded.schemaVersion).toBe(3);
    expect(decoded.data.openingPresets).toEqual({});
    expect(decoded.data.ordering.openingPresetOrder).toEqual([]);
    expect(decoded.data.ordering.scriptOrder).toEqual([]);
    expect(decoded.data.version).toBe('1.0.0');
  });

  it('never admits script entries through a shipped v2 envelope', () => {
    const hostile = frozenAuthoringDraftV2
      .replace('"entries":{', `"entries":{"${scriptEntryId}":${scriptEntryJson},`);
    expect(authoringDraftCodec.safeDecode(JSON.parse(hostile)).success).toBe(false);
    const withOrder = hostile.replace('"styleOrder":[]', `"styleOrder":[],"scriptOrder":["${scriptEntryId}"]`);
    expect(authoringDraftCodec.safeDecode(JSON.parse(withOrder)).success).toBe(false);
  });

  it('writes v3 and round-trips script entries in their own order', () => {
    const v2 = decodeFrozenBytes(authoringDraftCodec, frozenAuthoringDraftV2).data;
    const draft = {
      ...v2,
      entries: { ...v2.entries, [scriptEntryId]: JSON.parse(scriptEntryJson) },
      ordering: { ...v2.ordering, scriptOrder: [scriptEntryId] },
    };
    const encoded = authoringDraftCodec.encode(draft);

    expect(encoded.schemaVersion).toBe(3);
    expect(authoringDraftCodec.decode(JSON.parse(JSON.stringify(encoded)))).toEqual(encoded);
    expect(authoringDraftCodec.safeDecode({
      ...encoded,
      data: { ...draft, ordering: { ...draft.ordering, scriptOrder: [] } },
    }).success).toBe(false);
    expect(authoringDraftCodec.safeDecode({
      ...encoded,
      data: { ...draft, ordering: { ...draft.ordering, regexOrder: [entryId, scriptEntryId] } },
    }).success).toBe(false);
  });

  it('reads every entry-content tag of a v3 Draft as the current version', () => {
    const v2 = JSON.parse(frozenAuthoringDraftV2) as { data: Readonly<{ ordering: object }> };
    const taggedV1 = { schemaVersion: 3, data: { ...v2.data, contentVersion: 1 } };
    const decoded = authoringDraftCodec.decode(taggedV1);

    expect(decoded.data.contentVersion).toBe(2);
    expect(decoded.data.ordering.scriptOrder).toEqual([]);
    expect(authoringDraftCodec.encode(decoded.data).data.contentVersion).toBe(2);

    const scriptInV1 = JSON.parse(JSON.stringify(taggedV1).replace('"entries":{', `"entries":{"${scriptEntryId}":${scriptEntryJson},`)) as typeof taggedV1;
    expect(authoringDraftCodec.safeDecode(scriptInV1).success).toBe(false);
    expect(authoringDraftCodec.safeDecode({
      schemaVersion: 3,
      data: { ...taggedV1.data, ordering: { ...taggedV1.data.ordering, scriptOrder: [] } },
    }).success).toBe(false);
    expect(authoringDraftCodec.safeDecode({ schemaVersion: 3, data: { ...taggedV1.data, contentVersion: 3 } }).success)
      .toBe(false);
  });

  it('fails closed on a future draft envelope version', () => {
    expect(authoringDraftCodec.safeDecode({
      ...decodeFrozenBytes(authoringDraftCodec, frozenAuthoringDraftV2),
      schemaVersion: 4,
    }).success).toBe(false);
  });
});
