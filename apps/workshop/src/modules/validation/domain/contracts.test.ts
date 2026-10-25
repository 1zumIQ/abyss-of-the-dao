import { describe, expect, it } from 'vitest';
import { decodeFrozenBytes } from '@daoyuan/schema/versioned-envelope-testing';

import { validationExecutionReportCodec } from './contracts';
import { validationSnapshotCodec } from '@daoyuan/domain/submission/validation-snapshot';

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
  it('migrates frozen v1 snapshot bytes and normalizes the inner draft to v2', () => {
    const decoded = decodeFrozenBytes(validationSnapshotCodec, frozenValidationSnapshotV1);

    expect(decoded.schemaVersion).toBe(2);
    // The v1 → v2 migration re-reads the persisted v1 draft through the
    // aggregate draft codec, normalizing the additive preset collection.
    expect(decoded.data.draft.schemaVersion).toBe(2);
    expect(decoded.data.draft.data.openingPresets).toEqual({});
    expect(decoded.data.draft.data.ordering.openingPresetOrder).toEqual([]);
    // Pre-existing snapshot identity and draft content survive unchanged.
    expect(decoded.data.packageId).toBe(modPackageId);
    expect(decoded.data.draft.data.ordering.regexOrder).toEqual([entryId]);
    expect(decoded.data.assetSources).toEqual({});
    expect(decoded.data.trustedCatalog.data).toEqual({ cardManifests: [], packages: [] });
  });

  it('reads frozen v2 snapshot bytes without reinterpreting them', () => {
    const decoded = decodeFrozenBytes(validationSnapshotCodec, frozenValidationSnapshotV2);

    expect(decoded.schemaVersion).toBe(2);
    expect(decoded.data.draft.schemaVersion).toBe(2);
    expect(decoded.data.draft.data.version).toBe('1.0.0');
    expect(decoded.data.draft.data.openingPresets).toEqual({});
  });

  it('fails closed on a future snapshot envelope version', () => {
    expect(validationSnapshotCodec.safeDecode({
      ...decodeFrozenBytes(validationSnapshotCodec, frozenValidationSnapshotV2),
      schemaVersion: 3,
    }).success).toBe(false);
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
