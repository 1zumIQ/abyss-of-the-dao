import { CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION } from '@daoyuan/domain/entry-content';
import { materializeSubmissionContent } from './materialize';
import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  LegacyInlineEntryContentError,
  materializedAuthoringDraftDataSchema,
} from '@daoyuan/domain/mod-content/draft';

import {
  decodeFrozenSubmissionAssetEntry,
  legacySubmissionContentCodecV3,
  projectStoredValidationSnapshotToSubmissionContent,
  projectValidationSnapshotToSubmissionContent,
  submissionContentCodec,
  submissionReviewQueueSummaryCodec,
} from './content';
import {
  createStoredValidationSnapshot,
  createValidValidationDraft,
  createValidValidationSnapshot,
  validationTestIds,
} from './testing/validation-fixtures';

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

const scriptEntryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a0c';
const scriptEntryJson = `{"type":"script","content":{"name":"示例脚本","enabled":true,"content":"export {}","info":"","button":{"enabled":false,"buttons":[]},"data":{},"export_with":{"data":true,"button":true}}}`;

/**
 * Frozen bytes of the single-version v1 review queue summary writer.
 */
const frozenReviewQueueSummaryV1 = `{"schemaVersion":1,"data":{"packageId":"${modPackageId}","packageType":"mod","version":"1.0.0","displayName":"示例 MOD"}}`;

describe('submission content persistence codec', () => {
  it('migrates frozen v1 content bytes to the current v3 reader shape', () => {
    const decoded = decodeFrozenBytes(legacySubmissionContentCodecV3, frozenSubmissionContentV1);

    expect(decoded.schemaVersion).toBe(3);
    expect(decoded.data.ordering.scriptOrder).toEqual([]);
    // The v1 → v2 migration normalizes the additive preset collection to empty.
    expect(decoded.data.openingPresets).toEqual({});
    expect(decoded.data.ordering.openingPresetOrder).toEqual([]);
    // Pre-existing content survives the migration unchanged.
    expect(decoded.data.package).toMatchObject({ id: modPackageId, version: '1.0.0' });
    expect(decoded.data.dependencies).toEqual({ 'daoyuan.core': '^1.0.0' });
    expect(decoded.data.ordering.regexOrder).toEqual([entryId]);
    // A historical entry is read as an addition under its own package.
    expect(decoded.data.entries[entryId]).toMatchObject({
      operation: 'add',
      content: { id: regexId, placement: [1], promptOnly: true },
    });
  });

  it('migrates frozen v2 content bytes with an empty script order', () => {
    const decoded = decodeFrozenBytes(legacySubmissionContentCodecV3, frozenSubmissionContentV2);

    expect(decoded.schemaVersion).toBe(3);
    expect(decoded.data.ordering.scriptOrder).toEqual([]);
    expect(decoded.data.openingPresets).toEqual({});
    expect(decoded.data.ordering.openingPresetOrder).toEqual([]);
    expect(decoded.data.summary).toBe('一个用于夹具的最小 MOD');
  });

  it('never admits script entries through a shipped v2 envelope', () => {
    const hostile = frozenSubmissionContentV2.replace(
      `"entries":{`,
      `"entries":{"${scriptEntryId}":${scriptEntryJson},`,
    );
    expect(legacySubmissionContentCodecV3.safeDecode(JSON.parse(hostile)).success).toBe(false);
  });

  it('writes v3 content that carries a labelled script entry', () => {
    const v2 = decodeFrozenBytes(legacySubmissionContentCodecV3, frozenSubmissionContentV2).data;
    const content = {
      ...v2,
      entries: { ...v2.entries, [scriptEntryId]: { ...JSON.parse(scriptEntryJson), operation: 'add' } },
      ordering: { ...v2.ordering, scriptOrder: [scriptEntryId] },
    };
    const encoded = legacySubmissionContentCodecV3.encode(content);

    expect(encoded.schemaVersion).toBe(3);
    expect(legacySubmissionContentCodecV3.decode(JSON.parse(JSON.stringify(encoded)))).toEqual(encoded);
    const unlabelled = structuredClone(content);
    const script = unlabelled.entries[scriptEntryId];
    if (script?.type !== 'script') throw new Error('Expected script fixture');
    script.content.name = '';
    expect(legacySubmissionContentCodecV3.safeDecode({ schemaVersion: 3, data: unlabelled }).success).toBe(false);
  });

  it('reads every entry-content tag of v3 content as the current version', () => {
    const v2 = JSON.parse(frozenSubmissionContentV2) as { data: Record<string, unknown> };
    const taggedV1 = { schemaVersion: 3, data: { ...v2.data, contentVersion: 1 } };
    const decoded = legacySubmissionContentCodecV3.decode(taggedV1);

    expect(decoded.data.contentVersion).toBe(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);
    expect(decoded.data.ordering.scriptOrder).toEqual([]);
    const scriptInV1 = JSON.parse(JSON.stringify(taggedV1).replace('"entries":{', `"entries":{"${scriptEntryId}":${scriptEntryJson},`)) as typeof taggedV1;
    expect(legacySubmissionContentCodecV3.safeDecode(scriptInV1).success).toBe(false);
    expect(legacySubmissionContentCodecV3.safeDecode({
      schemaVersion: 3,
      data: { ...taggedV1.data, contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION + 1 },
    }).success).toBe(false);
  });

  it('fails closed on a future content envelope version', () => {
    expect(legacySubmissionContentCodecV3.safeDecode({
      ...decodeFrozenBytes(legacySubmissionContentCodecV3, frozenSubmissionContentV2),
      schemaVersion: 4,
    }).success).toBe(false);
  });
});

const privateObjectId = '0190f0b2-6a5e-7c1d-8e2f-3a4b5c6d7e8f';
const blobId = `sha256:${'c'.repeat(64)}`;

describe('submission content v4 references', () => {
  it.each(['worldbook', 'character'] as const)('keeps the %s scope separate from authored fields through submission', type => {
    const draft = createValidValidationDraft();
    const id = validationTestIds.entryId;
    const original = draft.entries[id];
    if (original?.type !== 'worldbook' || original.operation !== 'add') throw new Error('Expected a Worldbook addition');
    const content = { ...original.content, displayName: '小明', mvuScope: 'plot' as const };
    draft.entries[id] = { type, operation: 'add', content };
    const { snapshot } = createStoredValidationSnapshot(createValidValidationSnapshot({ draft }));
    const projected = projectStoredValidationSnapshotToSubmissionContent(snapshot);
    if (!projected.success) throw new Error('Expected a valid submission');
    const stored = submissionContentCodec.encode(projected.data);
    expect(submissionContentCodec.decode(stored).data.entries[id]).toEqual({ type, operation: 'add', content });
    expect(submissionContentCodec.safeDecode({ ...stored, data: { ...stored.data, contentVersion: 4 } }).success).toBe(false);
  });

  it('fails closed on shipped content that keeps Regex bodies inline', () => {
    expect(() => submissionContentCodec.decode(JSON.parse(frozenSubmissionContentV1))).toThrow(LegacyInlineEntryContentError);
  });

  it('writes v4 Regex and script references and requires released labels', () => {
    const v2 = JSON.parse(frozenSubmissionContentV2) as { data: Record<string, unknown> & { ordering: object } };
    const content = {
      ...v2.data,
      contentVersion: CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
      entries: {
        [entryId]: {
          type: 'regex', operation: 'add', name: '示例正则', enabled: true, localId: regexId,
          source: { kind: 'draft_private', privateObjectId, blobId, byteLength: 40 },
        },
        [scriptEntryId]: {
          type: 'script', operation: 'add', name: '示例脚本', enabled: true,
          source: { kind: 'draft_private', privateObjectId, blobId, byteLength: 40 },
        },
      },
      ordering: { ...v2.data.ordering, scriptOrder: [scriptEntryId] },
    };
    const encoded = submissionContentCodec.encode(content as never);

    expect(encoded.schemaVersion).toBe(4);
    expect(submissionContentCodec.decode(JSON.parse(JSON.stringify(encoded)))).toEqual(encoded);
    const unlabelled = structuredClone(content);
    unlabelled.entries[scriptEntryId].name = '';
    expect(submissionContentCodec.safeDecode({ schemaVersion: 4, data: unlabelled }).success).toBe(false);
    expect(submissionContentCodec.safeDecode({ schemaVersion: 5, data: content }).success).toBe(false);
  });
});

describe('submission content replacements', () => {
  const replacementId = 'entry_01890d57-02d8-7cc1-98a1-123456789a0d';
  const replacement = (patch: readonly object[]) => ({
    type: 'worldbook',
    operation: 'replace',
    target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow' },
    patch,
  });
  const describeSnow = { op: 'replace', path: '/worldbook/content', value: 'Snow melts.' };

  function snapshotWith(overrides: Readonly<{ entries?: Record<string, unknown>; additions?: boolean; dependencies?: object }>) {
    const draft = createValidValidationDraft();
    const additions = overrides.additions ?? true;
    return createValidValidationSnapshot({
      draft: materializedAuthoringDraftDataSchema.parse({
        ...draft,
        dependencies: overrides.dependencies ?? draft.dependencies,
        entries: { ...(additions ? draft.entries : {}), ...overrides.entries },
        ordering: { ...draft.ordering, worldbookOrder: additions ? draft.ordering.worldbookOrder : [] },
      }),
    });
  }

  it('submits a replacement as authored beside the additions', () => {
    const projected = projectValidationSnapshotToSubmissionContent(snapshotWith({
      entries: { [replacementId]: replacement([describeSnow]) },
    }));

    expect(projected).toMatchObject({ success: true, data: { entries: { [replacementId]: replacement([describeSnow]) } } });
  });

  it('accepts a release of patches alone as runtime content', () => {
    const projected = projectValidationSnapshotToSubmissionContent(snapshotWith({
      additions: false,
      entries: { [replacementId]: replacement([describeSnow]) },
    }));

    expect(projected.success).toBe(true);
  });

  it('requires a submitted replacement to hold a patch operation', () => {
    const projected = projectValidationSnapshotToSubmissionContent(snapshotWith({
      entries: { [replacementId]: replacement([]) },
    }));

    expect(projected).toMatchObject({ success: false, issues: [{ path: ['entries', replacementId, 'patch'] }] });
  });

  it('reuses one deeply frozen projection of a frozen snapshot', () => {
    const accepted = Object.freeze(snapshotWith({ entries: { [replacementId]: replacement([describeSnow]) } }));
    const refused = Object.freeze(snapshotWith({ entries: { [replacementId]: replacement([]) } }));
    const projected = projectValidationSnapshotToSubmissionContent(accepted);
    const rejected = projectValidationSnapshotToSubmissionContent(refused);

    expect(projectValidationSnapshotToSubmissionContent(accepted)).toBe(projected);
    if (!projected.success || rejected.success) throw new Error('Expected one accepted and one refused projection');
    expect(Object.isFrozen(projected.data.entries[replacementId])).toBe(true);
    expect(Object.isFrozen(projected.data.ordering.worldbookOrder)).toBe(true);
    expect(Object.isFrozen(rejected.issues[0]?.path)).toBe(true);
  });

  it('still requires a dependency path for a release of patches alone', () => {
    const projected = projectValidationSnapshotToSubmissionContent(snapshotWith({
      additions: false,
      dependencies: {},
      entries: { [replacementId]: replacement([describeSnow]) },
    }));

    // The missing path and the missing direct dependency on the target owner are both reported.
    expect(projected).toMatchObject({
      success: false,
      issues: expect.arrayContaining([
        expect.objectContaining({ path: ['dependencies'] }),
        expect.objectContaining({ path: ['entries', replacementId, 'target', 'packageId'] }),
      ]),
    });
  });

  it('keeps script edits private until materializing the ordered declaration for publication', async () => {
    const patch = [
      { op: 'test', path: '/enabled', value: true },
      { op: 'replace', path: '/content', value: 'render();' },
    ];
    const target = { packageId: 'daoyuan.core', entryId: 'daoyuan.script.wiki' };
    const entry = { type: 'script', operation: 'replace', target, patch };
    const { snapshot, store } = createStoredValidationSnapshot(snapshotWith({ entries: { [replacementId]: entry } }));
    const projected = projectStoredValidationSnapshotToSubmissionContent(snapshot);
    if (!projected.success) throw new TypeError('Expected stored content');
    const frozen = submissionContentCodec.decode(submissionContentCodec.encode(projected.data)).data;
    expect(frozen.entries[replacementId]).toEqual({
      type: 'script', operation: 'replace', target, source: expect.objectContaining({ kind: 'draft_private' }),
    });
    expect(store.reads()).toBe(0);
    const content = await materializeSubmissionContent(frozen, store.resolver);
    expect(content.entries[replacementId]).toEqual(entry);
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

/** One frozen `data.assets` member, as every shipped envelope version stores it. */
const frozenAssetEntry = Object.freeze({
  label: 'Snow portrait',
  path: 'assets/portrait.webp',
  blobId: `sha256:${'e'.repeat(64)}`,
  source: Object.freeze({
    kind: 'draft_private',
    environment: 'preview',
    privateObjectId: '019b1022-8a8e-7a86-96e8-3d458ac3721a',
    normalizerVersion: 'static-lossless-webp-v3',
    blobId: `sha256:${'e'.repeat(64)}`,
    sha256: 'e'.repeat(64),
    mimeType: 'image/webp',
    width: 64,
    height: 48,
    byteLength: 4_096,
    blurDataURL: 'data:image/webp;base64,AAAA',
  }),
});

describe('a single frozen submission asset entry', () => {
  it.each([1, 2, 3, 4])('decodes the entry of a v%i envelope unchanged', (schemaVersion) => {
    expect(decodeFrozenSubmissionAssetEntry(schemaVersion, frozenAssetEntry))
      .toEqual({ ok: true, asset: frozenAssetEntry });
  });

  it.each([5, null])('rejects an entry of envelope version %s', (schemaVersion) => {
    expect(decodeFrozenSubmissionAssetEntry(schemaVersion, frozenAssetEntry))
      .toMatchObject({ ok: false, reason: 'unknown_version' });
  });

  it('reports an entry a shipped envelope does not hold as absent', () => {
    expect(decodeFrozenSubmissionAssetEntry(4, null)).toEqual({ ok: false, reason: 'absent' });
  });

  it.each([
    ['names another blob than its source', { ...frozenAssetEntry, blobId: `sha256:${'f'.repeat(64)}` }],
    ['carries an unknown key', { ...frozenAssetEntry, additive: true }],
    ['has no source', { label: frozenAssetEntry.label, path: frozenAssetEntry.path, blobId: frozenAssetEntry.blobId }],
  ])('rejects an entry that %s', (_case, entry) => {
    expect(decodeFrozenSubmissionAssetEntry(4, entry)).toMatchObject({ ok: false, reason: 'invalid' });
  });
});
