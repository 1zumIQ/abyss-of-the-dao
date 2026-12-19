import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  authoringDraftCodec,
  collectDraftEntryContentSources,
  legacyAuthoringDraftCodecV3,
  LegacyInlineEntryContentError,
} from './draft';
import { projectDraftEntryPlatformIdentity } from './draft-entry-identity';
import { zodIssue, zodIssuesThrownBy } from '../../testing/zod-issues';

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
    const decoded = decodeFrozenBytes(legacyAuthoringDraftCodecV3, frozenAuthoringDraftV1);

    expect(decoded.schemaVersion).toBe(3);
    // The v1 → v2 migration normalizes the additive preset collection to empty.
    expect(decoded.data.openingPresets).toEqual({});
    expect(decoded.data.ordering.openingPresetOrder).toEqual([]);
    expect(decoded.data.ordering.scriptOrder).toEqual([]);
    // Pre-existing draft content survives the migration unchanged.
    expect(decoded.data.ordering.regexOrder).toEqual([entryId]);
    // A historical entry is read as an addition under its own package.
    expect(decoded.data.entries[entryId]).toMatchObject({
      operation: 'add',
      content: { id: regexId, placement: [1], promptOnly: true },
    });
  });

  it('migrates shipped frozen v2 draft bytes with an empty script order', () => {
    const decoded = decodeFrozenBytes(legacyAuthoringDraftCodecV3, frozenAuthoringDraftV2);

    expect(decoded.schemaVersion).toBe(3);
    expect(decoded.data.openingPresets).toEqual({});
    expect(decoded.data.ordering.openingPresetOrder).toEqual([]);
    expect(decoded.data.ordering.scriptOrder).toEqual([]);
    expect(decoded.data.version).toBe('1.0.0');
  });

  it('never admits script entries through a shipped v2 envelope', () => {
    const hostile = frozenAuthoringDraftV2
      .replace('"entries":{', `"entries":{"${scriptEntryId}":${scriptEntryJson},`);
    expect(legacyAuthoringDraftCodecV3.safeDecode(JSON.parse(hostile)).success).toBe(false);
    const withOrder = hostile.replace('"styleOrder":[]', `"styleOrder":[],"scriptOrder":["${scriptEntryId}"]`);
    expect(legacyAuthoringDraftCodecV3.safeDecode(JSON.parse(withOrder)).success).toBe(false);
  });

  it('writes v3 and round-trips script entries in their own order', () => {
    const v2 = decodeFrozenBytes(legacyAuthoringDraftCodecV3, frozenAuthoringDraftV2).data;
    const draft = {
      ...v2,
      entries: { ...v2.entries, [scriptEntryId]: { ...JSON.parse(scriptEntryJson), operation: 'add' } },
      ordering: { ...v2.ordering, scriptOrder: [scriptEntryId] },
    };
    const encoded = legacyAuthoringDraftCodecV3.encode(draft);

    expect(encoded.schemaVersion).toBe(3);
    expect(legacyAuthoringDraftCodecV3.decode(JSON.parse(JSON.stringify(encoded)))).toEqual(encoded);
    expect(legacyAuthoringDraftCodecV3.safeDecode({
      ...encoded,
      data: { ...draft, ordering: { ...draft.ordering, scriptOrder: [] } },
    }).success).toBe(false);
    expect(legacyAuthoringDraftCodecV3.safeDecode({
      ...encoded,
      data: { ...draft, ordering: { ...draft.ordering, regexOrder: [entryId, scriptEntryId] } },
    }).success).toBe(false);
  });

  it('reads every entry-content tag of a v3 Draft as the current version', () => {
    const v2 = JSON.parse(frozenAuthoringDraftV2) as { data: Readonly<{ ordering: object }> };
    const taggedV1 = { schemaVersion: 3, data: { ...v2.data, contentVersion: 1 } };
    const decoded = legacyAuthoringDraftCodecV3.decode(taggedV1);

    expect(decoded.data.contentVersion).toBe(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);
    expect(decoded.data.ordering.scriptOrder).toEqual([]);
    expect(legacyAuthoringDraftCodecV3.encode(decoded.data).data.contentVersion).toBe(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);

    const scriptInV1 = JSON.parse(JSON.stringify(taggedV1).replace('"entries":{', `"entries":{"${scriptEntryId}":${scriptEntryJson},`)) as typeof taggedV1;
    expect(legacyAuthoringDraftCodecV3.safeDecode(scriptInV1).success).toBe(false);
    expect(legacyAuthoringDraftCodecV3.safeDecode({
      schemaVersion: 3,
      data: { ...taggedV1.data, ordering: { ...taggedV1.data.ordering, scriptOrder: [] } },
    }).success).toBe(false);
    expect(legacyAuthoringDraftCodecV3.safeDecode({
      schemaVersion: 3,
      data: { ...taggedV1.data, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION + 1 },
    }).success).toBe(false);
  });

  it('fails closed on a future draft envelope version', () => {
    expect(legacyAuthoringDraftCodecV3.safeDecode({
      ...decodeFrozenBytes(legacyAuthoringDraftCodecV3, frozenAuthoringDraftV2),
      schemaVersion: 4,
    }).success).toBe(false);
  });
});

const privateObjectId = '0190f0b2-6a5e-7c1d-8e2f-3a4b5c6d7e8f';
const blobId = `sha256:${'a'.repeat(64)}`;
const regexReference = {
  type: 'regex',
  name: '示例正则',
  enabled: true,
  localId: regexId,
  source: { kind: 'draft_private', privateObjectId, blobId, byteLength: 321 },
};
/** The same reference at the current entry-content version, which states its operation. */
const currentRegexReference = { ...regexReference, operation: 'add' };

describe('authoring draft v4 references', () => {
  it('fails closed on shipped Drafts that keep Regex/script bodies inline', () => {
    expect(() => authoringDraftCodec.decode(JSON.parse(frozenAuthoringDraftV1))).toThrow(LegacyInlineEntryContentError);
    expect(() => authoringDraftCodec.decode(JSON.parse(frozenAuthoringDraftV2))).toThrow(LegacyInlineEntryContentError);
  });

  it('reads a shipped Draft without Regex/script entries as current', () => {
    const v2 = JSON.parse(frozenAuthoringDraftV2) as { data: Record<string, unknown> & { ordering: object } };
    const decoded = authoringDraftCodec.decode({
      schemaVersion: 2,
      data: { ...v2.data, entries: {}, ordering: { ...v2.data.ordering, regexOrder: [] } },
    });

    expect(decoded.schemaVersion).toBe(4);
    expect(decoded.data.entries).toEqual({});
    expect(decoded.data.ordering.scriptOrder).toEqual([]);
  });

  it('writes v4 and round-trips Regex and script references without their content', () => {
    const v2 = JSON.parse(frozenAuthoringDraftV2) as { data: Record<string, unknown> & { ordering: object } };
    const draft = {
      ...v2.data,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entries: {
        [entryId]: currentRegexReference,
        [scriptEntryId]: {
          type: 'script',
          operation: 'add',
          name: '示例脚本',
          enabled: false,
          source: { kind: 'inherited_release', releaseId: privateObjectId, privateObjectId, blobId, byteLength: 12 },
        },
      },
      ordering: { ...v2.data.ordering, scriptOrder: [scriptEntryId] },
    };
    const encoded = authoringDraftCodec.encode(draft as never);

    expect(encoded.schemaVersion).toBe(4);
    expect(authoringDraftCodec.decode(JSON.parse(JSON.stringify(encoded)))).toEqual(encoded);
    expect([...collectDraftEntryContentSources(encoded.data).keys()].sort()).toEqual([entryId, scriptEntryId].sort());
    // A v4 reference never carries an inline body.
    expect(authoringDraftCodec.safeDecode({
      ...encoded,
      data: { ...encoded.data, entries: { ...encoded.data.entries, [entryId]: { ...currentRegexReference, content: {} } } },
    }).success).toBe(false);
  });

  it('reads a v4 Draft of an older entry-content version as the current Draft', () => {
    const v2 = JSON.parse(frozenAuthoringDraftV2) as { data: Record<string, unknown> & { ordering: object } };
    const decoded = authoringDraftCodec.decode({
      schemaVersion: 4,
      data: { ...v2.data, contentVersion: 1, entries: { [entryId]: regexReference } },
    });

    expect(decoded).toEqual({
      schemaVersion: 4,
      data: expect.objectContaining({ contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, ordering: { ...v2.data.ordering, scriptOrder: [] } }),
    });
    // Entry-content 1 has no script kind, so it holds no script ordering either.
    expect(authoringDraftCodec.safeDecode({
      schemaVersion: 4,
      data: { ...v2.data, contentVersion: 1, entries: {}, ordering: { ...v2.data.ordering, regexOrder: [], scriptOrder: [] } },
    }).success).toBe(false);
  });

  it('keeps Regex local IDs unique across references', () => {
    const v2 = JSON.parse(frozenAuthoringDraftV2) as { data: Record<string, unknown> & { ordering: object } };
    const secondEntryId = 'entry_3fa85f64-5717-7462-b3fc-2c963f66afa8';
    const result = authoringDraftCodec.safeDecode({
      schemaVersion: 4,
      data: {
        ...v2.data,
        contentVersion: 2,
        entries: { [entryId]: regexReference, [secondEntryId]: regexReference },
        ordering: { ...v2.data.ordering, regexOrder: [entryId, secondEntryId], scriptOrder: [] },
      },
    });

    expect(result.success).toBe(false);
  });

  it('fails closed on a future draft envelope version', () => {
    expect(authoringDraftCodec.safeDecode({ schemaVersion: 5, data: {} }).success).toBe(false);
  });
});

describe('authoring draft replacements', () => {
  const replacementId = 'entry_3fa85f64-5717-7462-b3fc-2c963f66afb1';
  const assetId = 'asset_3fa85f64-5717-7462-b3fc-2c963f66afb2';
  const assetBlobId = `sha256:${'b'.repeat(64)}`;
  const asset = {
    label: 'Winter outfit',
    path: 'assets/winter.webp',
    blobId: assetBlobId,
    source: { kind: 'draft_private', privateObjectId, blobId: assetBlobId },
  };
  const replacement = (patch: readonly object[]) => ({
    type: 'character',
    operation: 'replace',
    target: { packageId: `mod:pub_v1_${'c'.repeat(32)}.characters`, entryId: 'entry_3fa85f64-5717-7462-b3fc-2c963f66afb3' },
    patch,
  });
  const appendImage = { op: 'add', path: '/images/-', value: { assetId, theme: 'Winter', tags: ['outdoor'] } };

  function draftWith(entries: Record<string, unknown>, overrides: Record<string, unknown> = {}) {
    const v2 = JSON.parse(frozenAuthoringDraftV2) as { data: Record<string, unknown> & { ordering: object } };
    return {
      schemaVersion: 4,
      data: {
        ...v2.data,
        contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
        entries,
        ordering: { ...v2.data.ordering, regexOrder: [], scriptOrder: [] },
        assets: { [assetId]: asset },
        ...overrides,
      },
    };
  }

  it('keeps a replacement with no ordering slot and an unfinished patch', () => {
    const decoded = authoringDraftCodec.decode(draftWith({ [replacementId]: replacement([]) }));

    expect(decoded.data.entries[replacementId]).toEqual(replacement([]));
  });

  it('gives a replacement no ordering slot', () => {
    const draft = draftWith({ [replacementId]: replacement([]) });
    const ordered = { ...draft, data: { ...draft.data, ordering: { ...draft.data.ordering, worldbookOrder: [replacementId] } } };

    expect(zodIssuesThrownBy(() => authoringDraftCodec.decode(ordered)))
      .toContainEqual(zodIssue(['data', 'ordering', 'worldbookOrder'], 'custom'));
  });

  it('resolves the images a patch adds among the Draft\'s own assets', () => {
    expect(authoringDraftCodec.safeDecode(draftWith({ [replacementId]: replacement([appendImage]) })).success).toBe(true);
    expect(zodIssuesThrownBy(() => authoringDraftCodec.decode(draftWith({ [replacementId]: replacement([appendImage]) }, { assets: {} }))))
      .toContainEqual(zodIssue(['data', 'entries', replacementId, 'patch'], 'custom'));
  });

  it('claims no local ID, so replacements never collide with additions or each other', () => {
    const second = 'entry_3fa85f64-5717-7462-b3fc-2c963f66afb4';
    const regexPatch = {
      type: 'regex',
      operation: 'replace',
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.regex.snow' },
      patch: [{ op: 'replace', path: '/id', value: regexId }],
    };
    const decoded = authoringDraftCodec.decode(draftWith(
      { [entryId]: currentRegexReference, [replacementId]: regexPatch, [second]: regexPatch },
      { ordering: { ...draftWith({}).data.ordering, regexOrder: [entryId] } },
    ));

    expect(Object.keys(decoded.data.entries)).toHaveLength(3);
    expect(projectDraftEntryPlatformIdentity(decoded.data.entries[replacementId]!)).toEqual({ type: 'regex', localId: null });
  });
});
