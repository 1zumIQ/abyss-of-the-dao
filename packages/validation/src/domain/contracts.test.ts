import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import {
  validationExecutionReportCodec,
  validationExecutionReportMatchesLineage,
  validationReportLineage,
  validationReportMatchesRunCounts,
  validationCheckStaleReasons,
  validationRunStaleReasons,
} from './contracts';
import { legacyValidationSnapshotCodecV3, validationSnapshotCodec } from '@daoyuan/domain/submission/validation-snapshot';
import { LegacyInlineEntryContentError } from '@daoyuan/domain/mod-content/draft';

const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a0b';
const regexId = '3fa85f64-5717-4562-b3fc-2c963f66afa6';
const hash = 'a'.repeat(64);
const modPackageId = `mod:pub_v1_${'b'.repeat(32)}.snow`;
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789a01';

/**
 * Frozen bytes of the release-revision v1 Draft writer, reused verbatim as the
 * inner draft of the frozen validation snapshots (see draft.test.ts for the
 * original aggregate fixture).
 */
const regexEntryJson = `{"id":"${regexId}","scriptName":"示例正则","disabled":false,"runOnEdit":true,"findRegex":"/门派/(.*)/","trimStrings":[],"replaceString":"$1","placement":[1],"substituteRegex":0,"minDepth":null,"maxDepth":0,"markdownOnly":false,"promptOnly":true}`;
const draftV1DataJson = `{"version":"1.0.0","displayName":"示例 MOD","summary":"一个用于夹具的最小 MOD","tags":["story"],"dependencies":{},"conflicts":{},"entries":{"${entryId}":{"type":"regex","content":${regexEntryJson}}},"ordering":{"worldbookOrder":[],"regexOrder":["${entryId}"],"styleOrder":[]},"readme":null,"styles":{},"assets":{}}`;
const draftV2DataJson = `{"version":"1.0.0","displayName":"示例 MOD","summary":"一个用于夹具的最小 MOD","tags":["story"],"dependencies":{},"conflicts":{},"entries":{"${entryId}":{"type":"regex","content":${regexEntryJson}}},"ordering":{"worldbookOrder":[],"regexOrder":["${entryId}"],"styleOrder":[],"openingPresetOrder":[]},"openingPresets":{},"readme":null,"styles":{},"assets":{}}`;

/**
 * Frozen bytes of the validation snapshot writers. The v1 envelope mirrors the
 * release-revision key set (inner draft persisted as v1); the v2 envelope
 * mirrors the current writer after the draft envelope moved to v2.
 */
const snapshotFieldsJson = `"packageRecordId":"01890d57-02d8-7cc1-98a1-123456789a02","packageId":"${modPackageId}","packageType":"mod","workItemId":"01890d57-02d8-7cc1-98a1-123456789a03","draftId":"01890d57-02d8-7cc1-98a1-123456789a04","revision":0,"sourceDraftHash":"${hash}","baseRelease":null`;
const trustedCatalogJson = '{"schemaVersion":1,"data":{"cardManifests":[],"packages":[]}}';
const frozenValidationSnapshotV1 = `{"schemaVersion":1,"data":{${snapshotFieldsJson},"draft":{"schemaVersion":1,"data":${draftV1DataJson}},"assetSources":{},"catalogHash":"${hash}","trustedCatalog":${trustedCatalogJson}}}`;
const frozenValidationSnapshotV2 = `{"schemaVersion":2,"data":{${snapshotFieldsJson},"draft":{"schemaVersion":2,"data":${draftV2DataJson}},"assetSources":{},"catalogHash":"${hash}","trustedCatalog":${trustedCatalogJson}}}`;

/**
 * Frozen bytes of the v1 ValidationExecutionReport writer for both union
 * branches (completed passing report and infrastructure failure).
 */
const reportLineageJson = `"validationRunId":"${validationRunId}","snapshotId":"01890d57-02d8-7cc1-98a1-123456789a05","draftId":"01890d57-02d8-7cc1-98a1-123456789a04","revision":0,"sourceDraftHash":"${hash}","snapshotHash":"${hash}","catalogHash":"${hash}","rulesetVersion":"workshop-v1"`;
const frozenValidationReportCompletedV1 = `{"schemaVersion":1,"data":{"status":"completed",${reportLineageJson},"findings":[],"summary":{"errorCount":0,"warningCount":0,"infoCount":0,"gate":"passed"}}}`;
const frozenValidationReportFailedV1 = `{"schemaVersion":1,"data":{"status":"failed",${reportLineageJson},"failure":{"code":"rule_execution_failed","message":"规则执行失败","retryable":true,"failedRuleId":"entry_shape"}}}`;

describe('validation snapshot persistence codec', () => {
  it('migrates frozen v1 snapshot bytes and normalizes the inner draft to v3', () => {
    const decoded = decodeFrozenBytes(legacyValidationSnapshotCodecV3, frozenValidationSnapshotV1);

    expect(decoded.schemaVersion).toBe(3);
    // The migration re-reads the persisted v1 draft through the aggregate
    // draft codec, normalizing the additive preset and script collections.
    expect(decoded.data.draft.schemaVersion).toBe(3);
    expect(decoded.data.draft.data.ordering.scriptOrder).toEqual([]);
    expect(decoded.data.draft.data.openingPresets).toEqual({});
    expect(decoded.data.draft.data.ordering.openingPresetOrder).toEqual([]);
    // Pre-existing snapshot identity and draft content survive unchanged.
    expect(decoded.data.packageId).toBe(modPackageId);
    expect(decoded.data.draft.data.ordering.regexOrder).toEqual([entryId]);
    expect(decoded.data.assetSources).toEqual({});
    expect(decoded.data.trustedCatalog).toEqual({ schemaVersion: 1, data: { cardManifests: [], packages: [] } });
  });

  it('migrates frozen v2 snapshot bytes and keeps their frozen catalog envelope', () => {
    const decoded = decodeFrozenBytes(legacyValidationSnapshotCodecV3, frozenValidationSnapshotV2);

    expect(decoded.schemaVersion).toBe(3);
    expect(decoded.data.draft.schemaVersion).toBe(3);
    expect(decoded.data.draft.data.ordering.scriptOrder).toEqual([]);
    expect(decoded.data.trustedCatalog.schemaVersion).toBe(1);
    expect(decoded.data.draft.data.version).toBe('1.0.0');
    expect(decoded.data.draft.data.openingPresets).toEqual({});
  });

  it('fails closed on frozen inline Regex content in the current codec', () => {
    // Inline Regex bytes are read only by the legacy codec, for the resource backfill.
    expect(() => decodeFrozenBytes(validationSnapshotCodec, frozenValidationSnapshotV1))
      .toThrow(LegacyInlineEntryContentError);
  });

  it('fails closed on a future snapshot envelope version', () => {
    expect(legacyValidationSnapshotCodecV3.safeDecode({
      ...decodeFrozenBytes(legacyValidationSnapshotCodecV3, frozenValidationSnapshotV2),
      schemaVersion: 4,
    }).success).toBe(false);
  });

  it('never admits a script-capable draft or catalog inside a shipped v2 snapshot', () => {
    const scriptDraft = frozenValidationSnapshotV2.replace(
      '"draft":{"schemaVersion":2,"data":{',
      '"draft":{"schemaVersion":3,"data":{"contentVersion":2,',
    ).replace('"openingPresetOrder":[]}', '"openingPresetOrder":[],"scriptOrder":[]}');
    expect(legacyValidationSnapshotCodecV3.safeDecode(JSON.parse(scriptDraft)).success).toBe(false);
    const catalogV2 = frozenValidationSnapshotV2.replace(trustedCatalogJson, '{"schemaVersion":2,"data":{"cardManifests":[],"packages":[]}}');
    expect(legacyValidationSnapshotCodecV3.safeDecode(JSON.parse(catalogV2)).success).toBe(false);
    expect(legacyValidationSnapshotCodecV3.safeDecode(JSON.parse(scriptDraft.replace('{"schemaVersion":2,"data":{"packageRecordId"', '{"schemaVersion":3,"data":{"packageRecordId"'))).success).toBe(true);
  });
});

describe('validation execution report persistence codec', () => {
  it('reads frozen v1 completed report bytes without reinterpretation', () => {
    const decoded = decodeFrozenBytes(
      validationExecutionReportCodec,
      frozenValidationReportCompletedV1,
    );

    expect(decoded.schemaVersion).toBe(1);
    if (decoded.data.status !== 'completed') throw new Error('Expected completed report');
    expect(decoded.data.summary).toEqual({
      errorCount: 0,
      warningCount: 0,
      infoCount: 0,
      gate: 'passed',
    });
    expect(decoded.data.validationRunId).toBe(validationRunId);
  });

  it('reads frozen v1 failed report bytes without reinterpretation', () => {
    const decoded = decodeFrozenBytes(validationExecutionReportCodec, frozenValidationReportFailedV1);

    expect(decoded.schemaVersion).toBe(1);
    if (decoded.data.status !== 'failed') throw new Error('Expected failed report');
    expect(decoded.data.failure).toMatchObject({
      code: 'rule_execution_failed',
      retryable: true,
    });
  });

  it('fails closed on a future report envelope version', () => {
    expect(validationExecutionReportCodec.safeDecode({
      ...decodeFrozenBytes(validationExecutionReportCodec, frozenValidationReportFailedV1),
      schemaVersion: 2,
    }).success).toBe(false);
  });
});

describe('validation run facts', () => {
  const run = { validationRunId, snapshotId: '01890d57-02d8-7cc1-98a1-123456789a05', rulesetVersion: 'workshop-v1' };
  const snapshot = { draftId: '01890d57-02d8-7cc1-98a1-123456789a04', revision: 0, sourceDraftHash: hash, catalogHash: hash };

  it('matches a stored report only to the exact run and snapshot it was made from', () => {
    const report = decodeFrozenBytes(validationExecutionReportCodec, frozenValidationReportCompletedV1).data;
    const lineage = validationReportLineage(run, hash, snapshot);

    expect(validationExecutionReportMatchesLineage(report, lineage)).toBe(true);
    for (const [field, value] of Object.entries(lineage)) {
      const other = typeof value === 'number' ? value + 1 : `${value}0`;
      expect(validationExecutionReportMatchesLineage(report, { ...lineage, [field]: other })).toBe(false);
    }
  });

  it('expects the counts of a completed report on its row, and none for a failed one', () => {
    const none = { errorCount: null, warningCount: null, infoCount: null };
    const zero = { errorCount: 0, warningCount: 0, infoCount: 0 };
    const completed = decodeFrozenBytes(validationExecutionReportCodec, frozenValidationReportCompletedV1).data;
    const failed = decodeFrozenBytes(validationExecutionReportCodec, frozenValidationReportFailedV1).data;

    expect(validationReportMatchesRunCounts(completed, zero)).toBe(true);
    expect(validationReportMatchesRunCounts(completed, { ...zero, warningCount: 1 })).toBe(false);
    expect(validationReportMatchesRunCounts(completed, none)).toBe(false);
    expect(validationReportMatchesRunCounts(failed, none)).toBe(true);
    expect(validationReportMatchesRunCounts(failed, zero)).toBe(false);
  });

  it('names every reason a run is stale in one order', () => {
    const facts = { revision: 1, rulesetVersion: 'workshop-v1', catalogHash: hash };

    expect(validationRunStaleReasons(facts, { ...facts, editable: true })).toEqual([]);
    expect(validationRunStaleReasons(facts, { ...facts, catalogHash: 'b'.repeat(64), editable: true }))
      .toEqual(['catalog_changed']);
    expect(validationRunStaleReasons(facts, {
      revision: 2, rulesetVersion: 'workshop-v2', catalogHash: 'b'.repeat(64), editable: false,
    })).toEqual(['revision_changed', 'ruleset_changed', 'catalog_changed', 'workflow_not_editable']);
  });

  it('judges unchanged content by its ruleset and catalog alone', () => {
    const facts = { rulesetVersion: 'workshop-v1', catalogHash: hash };

    expect(validationCheckStaleReasons(facts, facts)).toEqual([]);
    expect(validationCheckStaleReasons({ ...facts, rulesetVersion: 'workshop-v0' }, facts)).toEqual(['ruleset_changed']);
    // A report without a recorded catalog cannot be shown to match the current one.
    expect(validationCheckStaleReasons({ ...facts, catalogHash: null }, facts)).toEqual(['catalog_changed']);
  });
});
