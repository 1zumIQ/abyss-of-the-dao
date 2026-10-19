import { describe, expect, it } from 'vitest';

import {
  authoringTavernInstallabilityBinding,
  characterNameRule,
} from '@/modules/content/domain/entry-rules';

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
import { projectValidatedSnapshotToSubmissionContent } from './submission-projection';
import { runValidationRuleset } from './runner';
import { characterInjectionDependencyRule } from './rules/character-injection-dependency';
import {
  createValidValidationSnapshot,
  validationTestIds,
} from './test-fixtures';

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

    expect(encoded.envelope.schemaVersion).toBe(2);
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
    const callerReport = structuredClone(report);
    const encodedReport = encodeValidationExecutionReport(callerReport);
    callerReport.rulesetVersion = 'caller-only-change';
    expect(encodedReport.envelope.data.rulesetVersion).toBe(report.rulesetVersion);
    if (encodedReport.envelope.data.status !== 'completed') {
      throw new Error('Expected an encoded completed report');
    }
    expect(sha256CanonicalJson(encodedReport.envelope).sha256)
      .toBe(encodedReport.reportHash);
    const callerEnvelope = structuredClone(encodedReport.envelope);
    const decodedReport = decodeValidationExecutionReport(callerEnvelope, encodedReport.reportHash);
    callerEnvelope.data.rulesetVersion = 'caller-only-change';
    expect(decodedReport.envelope).toEqual(encodedReport.envelope);
    expect(Object.isFrozen(callerEnvelope.data)).toBe(false);
    expect(Object.isFrozen(decodedReport.envelope.data)).toBe(true);
    if (decodedReport.envelope.data.status === 'completed') {
      expect(Object.isFrozen(decodedReport.envelope.data.findings)).toBe(true);
    }
    const futureReport = { ...encodedReport.envelope, schemaVersion: 2 };
    expect(() => decodeValidationExecutionReport(futureReport, sha256CanonicalJson(futureReport).sha256))
      .toThrow();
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
    const displayName = projection.data.package.displayName;
    projection.data.package.displayName = 'Changed caller-owned display name';
    expect(encodedContent.envelope.data.package.displayName).toBe(displayName);
    expect(() => {
      encodedContent.envelope.data.package.displayName = 'Cannot change signed content';
    }).toThrow(TypeError);
  });

  it('preserves the active author selection and shares entry rule definitions', () => {
    expect(activeWorkshopValidationRuleset.rulesetVersion).toBe('2026-09-07.v1');
    expect(activeWorkshopValidationRuleset.rules.map(({ definition, severity }) => (
      `${definition.ruleId}@${definition.ruleVersion}:${severity}`
    ))).toEqual([
      'submission.schema@3:error',
      'character.name@1:error',
      'character.injection-dependency@1:error',
      'tavern.installability@1:error',
      'package.identity-semver@1:error',
      'relations.graph@3:error',
      'resources.references@1:error',
      'archive.submission-closure@2:error',
      'resources.unused-assets@1:warning',
    ]);
    expect(activeWorkshopValidationRuleset.rules[1].definition).toBe(characterNameRule);
    expect(activeWorkshopValidationRuleset.rules[2].definition)
      .toBe(characterInjectionDependencyRule);
    expect(activeWorkshopValidationRuleset.rules[3].definition)
      .toBe(authoringTavernInstallabilityBinding.rule);
  });
});


describe('historical validation snapshot bytes', () => {
  it('checks V1 wire hashes before normalizing the nested draft', () => {
    const snapshot = createValidValidationSnapshot();
    const { openingPresets: ignored, ordering, ...oldDraft } = snapshot.draft.data;
    const { openingPresetOrder: ignoredOrder, ...oldOrdering } = ordering;
    void ignored; void ignoredOrder;
    const oldEnvelope = { schemaVersion: 1, data: { ...snapshot, draft: { schemaVersion: 1, data: { ...oldDraft, ordering: oldOrdering } } } };
    const identity = sha256CanonicalJson(oldEnvelope);
    const expected = { snapshotHash: identity.sha256, payloadBytes: Buffer.byteLength(identity.canonicalJson) };
    const decoded = decodeValidationSnapshot(oldEnvelope, expected);
    expect(decoded.snapshotHash).toBe(identity.sha256);
    expect(decoded.envelope.schemaVersion).toBe(2);
    expect(decoded.envelope.data.draft.data.openingPresets).toEqual({});
    expect(() => decodeValidationSnapshot({ ...oldEnvelope, data: { ...oldEnvelope.data, revision: 42 } }, expected)).toThrow();
  });
});
