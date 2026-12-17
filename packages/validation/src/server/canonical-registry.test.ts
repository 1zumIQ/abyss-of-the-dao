import { canonicalJsonIdentity, canonicalJsonSha256 } from '@daoyuan/schema/canonical-json-identity';
import { describe, expect, it } from 'vitest';

import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
import {
  decodeValidationExecutionReport,
  decodeValidationSnapshot,
  decodeValidationSnapshotWithLineage,
  encodeSubmissionContent,
  encodeValidationExecutionReport,
  encodeValidationSnapshot,
} from './canonical';
import { projectValidatedSnapshotToSubmissionContent } from './submission-projection';
import { runValidationRuleset } from './runner';
import {
  createValidStoredValidationSnapshot,
  createValidValidationSnapshot,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';

/** A thrown ZodError, identified by one issue's path and code. */
const zodIssue = (path: readonly PropertyKey[], code: string) =>
  expect.objectContaining({ issues: expect.arrayContaining([expect.objectContaining({ path, code })]) });

describe('validation canonical identities and code registry', () => {
  it('hashes current snapshot envelopes with deterministic JCS', () => {
    const snapshot = createValidStoredValidationSnapshot();
    const first = encodeValidationSnapshot(snapshot);
    const reordered = createValidStoredValidationSnapshot({
      draft: {
        ...createValidValidationSnapshot().draft.data,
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
    const extendedIdentity = canonicalJsonIdentity(extendedEnvelope);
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
    const extendedCatalogIdentity = canonicalJsonIdentity(extendedCatalogSnapshot);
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
    const snapshot = createValidStoredValidationSnapshot();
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
    })).toThrow(expect.objectContaining({ code: 'SNAPSHOT_HASH_MISMATCH' }));
    expect(() => decodeValidationSnapshot(encoded.envelope, {
      snapshotHash: encoded.snapshotHash + 'f',
      payloadBytes: encoded.payloadBytes,
    })).toThrow(expect.objectContaining({ code: 'SNAPSHOT_HASH_MISMATCH' }));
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
    const poisonedIdentity = canonicalJsonIdentity(poisonedEnvelope);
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
    const snapshot = createValidStoredValidationSnapshot();
    const encoded = encodeValidationSnapshot(snapshot);

    expect(encoded.envelope.schemaVersion).toBe(4);
    expect(canonicalJsonSha256(encoded.envelope)).toBe(encoded.snapshotHash);
  });

  it('binds report and submission envelopes to their canonical hashes', async () => {
    const snapshot = createValidStoredValidationSnapshot();
    const snapshotHash = encodeValidationSnapshot(snapshot).snapshotHash;
    const report = await runValidationRuleset({
      validationRunId: validationTestIds.validationRunId,
      snapshotId: validationTestIds.snapshotId,
      snapshot,
      snapshotHash,
      registry: activeWorkshopValidationRuleset,
      entryContent: { read: () => Promise.reject(new Error('The fixture has no entry content')) },
    });
    if (report.status !== 'completed') throw new Error('Expected a completed report');
    const callerReport = structuredClone(report);
    const encodedReport = encodeValidationExecutionReport(callerReport);
    callerReport.rulesetVersion = 'caller-only-change';
    expect(encodedReport.envelope.data.rulesetVersion).toBe(report.rulesetVersion);
    if (encodedReport.envelope.data.status !== 'completed') {
      throw new Error('Expected an encoded completed report');
    }
    expect(canonicalJsonSha256(encodedReport.envelope))
      .toBe(encodedReport.reportHash);
    const callerEnvelope = structuredClone(encodedReport.envelope);
    const decodedReport = decodeValidationExecutionReport(callerEnvelope, encodedReport.reportHash);
    callerEnvelope.data.rulesetVersion = 'caller-only-change';
    expect(decodedReport.envelope).toEqual(encodedReport.envelope);
    expect(Object.isFrozen(decodedReport.envelope.data)).toBe(true);
    if (decodedReport.envelope.data.status === 'completed') {
      expect(Object.isFrozen(decodedReport.envelope.data.findings)).toBe(true);
    }
    const futureReport = { ...encodedReport.envelope, schemaVersion: 2 };
    expect(() => decodeValidationExecutionReport(futureReport, canonicalJsonSha256(futureReport)))
      .toThrow(zodIssue(['schemaVersion'], 'invalid_value'));
    const extendedReportEnvelope = {
      ...encodedReport.envelope,
      envelopeExtension: true,
      data: {
        ...encodedReport.envelope.data,
        reportExtension: true,
      },
    };
    const extendedReportHash = canonicalJsonSha256(extendedReportEnvelope);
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
    expect(canonicalJsonSha256(encodedContent.envelope))
      .toBe(encodedContent.contentHash);
    const displayName = projection.data.package.displayName;
    projection.data.package.displayName = 'Changed caller-owned display name';
    expect(encodedContent.envelope.data.package.displayName).toBe(displayName);
    expect(() => {
      encodedContent.envelope.data.package.displayName = 'Cannot change signed content';
    }).toThrow(TypeError);
  });
});


