import { describe, expect, it } from 'vitest';

import { activeWorkshopValidationRuleset } from './active-ruleset';
import {
  ValidationCanonicalError,
  decodeValidationExecutionReport,
  decodeValidationSnapshot,
  decodeValidationSnapshotWithLineage,
  encodeSubmissionContent,
  encodeValidationExecutionReport,
  encodeValidationSnapshot,
  sha256CanonicalJson,
} from './canonical';
import {
  createValidationRulesetRegistry,
} from './registry';
import { projectValidatedSnapshotToSubmissionContent } from './submission-projection';
import { runValidationRuleset } from './runner';
import {
  createValidValidationSnapshot,
  validationTestIds,
} from './test-fixtures';
import { defineValidationRule } from './types';

describe('validation canonical identities and code registry', () => {
  it('hashes current snapshot envelopes with deterministic JCS', () => {
    const snapshot = createValidValidationSnapshot();
    const first = encodeValidationSnapshot(snapshot);
    const reordered = createValidValidationSnapshot({
      draft: {
        ...snapshot.draft.data,
        conflicts: Object.fromEntries(Object.entries(snapshot.draft.data.conflicts).reverse()),
        dependencies: Object.fromEntries(Object.entries(snapshot.draft.data.dependencies).reverse()),
      },
    });
    const second = encodeValidationSnapshot(reordered);

    expect(second.canonicalJson).toBe(first.canonicalJson);
    expect(second.snapshotHash).toBe(first.snapshotHash);
    expect(decodeValidationSnapshot(first.envelope, {
      snapshotHash: first.snapshotHash,
      payloadBytes: first.payloadBytes,
    })).toEqual(first);
    const extendedEnvelope = {
      ...first.envelope,
      envelopeExtension: true,
      data: { ...first.envelope.data, snapshotExtension: true },
    };
    const extendedIdentity = sha256CanonicalJson(extendedEnvelope);
    const decodedExtended = decodeValidationSnapshot(extendedEnvelope, {
      snapshotHash: extendedIdentity.sha256,
      payloadBytes: new TextEncoder().encode(extendedIdentity.canonicalJson).byteLength,
    });
    expect(decodedExtended.envelope).toEqual(first.envelope);
    expect(decodedExtended.snapshotHash).toBe(extendedIdentity.sha256);

    const extendedCatalog = {
      ...first.envelope.data.trustedCatalog,
      extension: true,
      data: {
        ...first.envelope.data.trustedCatalog.data,
        extension: true,
      },
    };
    const extendedCatalogSnapshot = {
      ...first.envelope,
      data: {
        ...first.envelope.data,
        trustedCatalog: extendedCatalog,
        catalogHash: first.envelope.data.catalogHash,
      },
    };
    const extendedCatalogIdentity = sha256CanonicalJson(extendedCatalogSnapshot);
    const normalized = decodeValidationSnapshot(extendedCatalogSnapshot, {
      snapshotHash: extendedCatalogIdentity.sha256,
      payloadBytes: new TextEncoder()
        .encode(extendedCatalogIdentity.canonicalJson).byteLength,
    });
    expect(normalized.envelope.data.trustedCatalog)
      .toEqual(first.envelope.data.trustedCatalog);
    expect(normalized.envelope.data.catalogHash).toBe(first.envelope.data.catalogHash);
  });

  it('binds the verified Draft wire identity and fails closed on catalog or snapshot drift', () => {
    const snapshot = createValidValidationSnapshot();
    const differentSourceDraft = encodeValidationSnapshot({
      ...snapshot,
      sourceDraftHash: '0'.repeat(64),
    });
    expect(differentSourceDraft.snapshotHash)
      .not.toBe(encodeValidationSnapshot(snapshot).snapshotHash);
    expect(() => encodeValidationSnapshot({
      ...snapshot,
      catalogHash: '0'.repeat(64),
    })).toThrow(expect.objectContaining({ code: 'CATALOG_HASH_MISMATCH' }));
    const encoded = encodeValidationSnapshot(snapshot);
    expect(() => decodeValidationSnapshot(encoded.envelope, {
      snapshotHash: '0'.repeat(64),
      payloadBytes: encoded.payloadBytes,
    }))
      .toThrow(ValidationCanonicalError);
    expect(() => decodeValidationSnapshot(encoded.envelope, {
      snapshotHash: encoded.snapshotHash,
      payloadBytes: encoded.payloadBytes + 1,
    })).toThrow(expect.objectContaining({ code: 'SNAPSHOT_PAYLOAD_BYTES_MISMATCH' }));

    const poisonedEnvelope = {
      ...encoded.envelope,
      data: {
        ...encoded.envelope.data,
        sourceDraftHash: '0'.repeat(64),
      },
    };
    expect(() => decodeValidationSnapshot(poisonedEnvelope, {
      snapshotHash: encoded.snapshotHash,
      payloadBytes: encoded.payloadBytes,
    }))
      .toThrow(expect.objectContaining({ code: 'SNAPSHOT_HASH_MISMATCH' }));
    const poisonedIdentity = sha256CanonicalJson(poisonedEnvelope);
    expect(() => decodeValidationSnapshot(
      poisonedEnvelope,
      {
        snapshotHash: poisonedIdentity.sha256,
        payloadBytes: new TextEncoder().encode(poisonedIdentity.canonicalJson).byteLength,
      },
    )).not.toThrow();
    expect(() => decodeValidationSnapshotWithLineage(
      poisonedEnvelope,
      {
        snapshotHash: poisonedIdentity.sha256,
        payloadBytes: new TextEncoder().encode(poisonedIdentity.canonicalJson).byteLength,
        packageRecordId: snapshot.packageRecordId,
        workItemId: snapshot.workItemId,
        draftId: snapshot.draftId,
        revision: snapshot.revision,
        sourceDraftHash: snapshot.sourceDraftHash,
      },
    )).toThrow(expect.objectContaining({ code: 'SNAPSHOT_LINEAGE_MISMATCH' }));
  });

  it('emits the current snapshot envelope with its canonical identity', () => {
    const snapshot = createValidValidationSnapshot();
    const encoded = encodeValidationSnapshot(snapshot);

    expect(encoded.envelope.schemaVersion).toBe(1);
    expect(sha256CanonicalJson(encoded.envelope).sha256).toBe(encoded.snapshotHash);
  });

  it('binds report and submission envelopes to their canonical hashes', async () => {
    const snapshot = createValidValidationSnapshot();
    const snapshotHash = encodeValidationSnapshot(snapshot).snapshotHash;
    const report = await runValidationRuleset({
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      snapshot,
      snapshotHash,
      registry: activeWorkshopValidationRuleset,
    });
    if (report.status !== 'completed') throw new Error('Expected a completed report');
    const encodedReport = encodeValidationExecutionReport(report);
    if (encodedReport.envelope.data.status !== 'completed') {
      throw new Error('Expected an encoded completed report');
    }
    expect(sha256CanonicalJson(encodedReport.envelope).sha256)
      .toBe(encodedReport.reportHash);
    const extendedReportEnvelope = {
      ...encodedReport.envelope,
      envelopeExtension: true,
      data: {
        ...encodedReport.envelope.data,
        reportExtension: true,
      },
    };
    const extendedReportHash = sha256CanonicalJson(extendedReportEnvelope).sha256;
    expect(decodeValidationExecutionReport(
      extendedReportEnvelope,
      extendedReportHash,
    ).envelope).toEqual(encodedReport.envelope);
    expect(() => decodeValidationExecutionReport(
      extendedReportEnvelope,
      encodedReport.reportHash,
    )).toThrow(expect.objectContaining({ code: 'REPORT_HASH_MISMATCH' }));

    const projection = projectValidatedSnapshotToSubmissionContent(snapshot);
    if (!projection.success) throw new Error('Expected valid submission projection');
    const encodedContent = encodeSubmissionContent(projection.data);
    expect(sha256CanonicalJson(encodedContent.envelope).sha256)
      .toBe(encodedContent.contentHash);
  });

  it('uses rulesetVersion as the active set identity and preserves rule order', () => {
    const first = defineValidationRule({
      ruleId: 'test.rule',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: () => [],
    });
    const second = defineValidationRule({
      ruleId: 'test.second',
      ruleVersion: '1',
      target: 'entries',
      evaluate: () => [],
    });
    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'v1',
      rules: [
        { definition: first, severity: 'warning' },
        { definition: second, severity: 'info' },
      ],
    });
    expect(registry.rulesetVersion).toBe('v1');
    expect(registry.rules.map(({ definition }) => definition.ruleId))
      .toEqual(['test.rule', 'test.second']);
  });

  it('rejects empty sets and duplicate rule IDs within an active set', () => {
    const rule = defineValidationRule({
      ruleId: 'test.rule',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: () => [],
    });
    expect(() => createValidationRulesetRegistry({
      rulesetVersion: 'v1',
      rules: [],
    })).toThrow();
    expect(() => createValidationRulesetRegistry({
      rulesetVersion: 'v1',
      rules: [
        { definition: rule, severity: 'error' },
        { definition: rule, severity: 'warning' },
      ],
    })).toThrow();
  });
});
