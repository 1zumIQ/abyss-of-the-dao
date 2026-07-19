import { describe, expect, it } from '@jest/globals';

import { validationRulesetDescriptorCodec } from '@/modules/validation/domain';

import { activeWorkshopValidationRuleset } from './active-ruleset';
import {
  ValidationCanonicalError,
  createValidationRulesetDescriptor,
  decodeValidationExecutionReport,
  decodeValidationSnapshot,
  encodeSubmissionContent,
  encodeValidationExecutionReport,
  encodeValidationSnapshot,
  sha256CanonicalJson,
} from './canonical';
import {
  ValidationRulesetIntegrityError,
  assertValidationRulesetDescriptor,
  assertValidationRulesetRegistryIntegrity,
  createValidationRulesetRegistry,
} from './registry';
import { projectValidatedSnapshotToSubmissionContent } from './submission-projection';
import { runValidationRuleset } from './runner';
import {
  createValidValidationSnapshot,
  validationTestIds,
} from './test-fixtures';
import { defineHashedValidationRule } from './types';

describe('validation canonical identities and code registry', () => {
  it('hashes snapshot and ruleset envelopes with deterministic JCS', () => {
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
    expect(decodeValidationSnapshot(extendedEnvelope, {
      snapshotHash: extendedIdentity.sha256,
      payloadBytes: new TextEncoder().encode(extendedIdentity.canonicalJson).byteLength,
    })).toEqual(first);

    const extendedCatalog = {
      ...first.envelope.data.trustedCatalog,
      extension: true,
      data: {
        ...first.envelope.data.trustedCatalog.data,
        extension: true,
      },
    };
    const extendedCatalogHash = sha256CanonicalJson(extendedCatalog).sha256;
    const extendedCatalogSnapshot = {
      ...first.envelope,
      data: {
        ...first.envelope.data,
        trustedCatalog: extendedCatalog,
        catalogHash: extendedCatalogHash,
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
    expect(normalized.envelope.data.catalogHash).toBe(extendedCatalogHash);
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
  });

  it('deep-freezes the canonical snapshot envelope before returning its hash', () => {
    const encoded = encodeValidationSnapshot(createValidValidationSnapshot());
    const dependencies = encoded.envelope.data.draft.data.dependencies as Record<
      string,
      string
    >;

    expect(Object.isFrozen(encoded.envelope.data.draft.data.dependencies)).toBe(true);
    expect(() => { dependencies.evil = '*'; }).toThrow();
    expect(sha256CanonicalJson(encoded.envelope).sha256).toBe(encoded.snapshotHash);
  });

  it('deep-freezes report and submission envelopes before returning hashes', async () => {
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
    const mutableSummary = encodedReport.envelope.data.summary as {
      gate: 'passed' | 'blocked';
    };
    expect(Object.isFrozen(encodedReport.envelope.data.summary)).toBe(true);
    expect(() => { mutableSummary.gate = 'blocked'; }).toThrow();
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
    const mutablePackage = encodedContent.envelope.data.package as {
      displayName: string;
    };
    expect(Object.isFrozen(encodedContent.envelope.data.package)).toBe(true);
    expect(() => { mutablePackage.displayName = 'Changed'; }).toThrow();
    expect(sha256CanonicalJson(encodedContent.envelope).sha256)
      .toBe(encodedContent.contentHash);
  });

  it('derives definitionHash from a reviewable semantic fingerprint, never function text', () => {
    const first = defineHashedValidationRule({
      ruleId: 'test.rule',
      ruleVersion: '1',
      semanticFingerprint: 'checks-one-contract-v1',
      target: 'snapshot',
      evaluate: () => [],
    });
    const sameSemanticsDifferentFunction = defineHashedValidationRule({
      ruleId: 'test.rule',
      ruleVersion: '1',
      semanticFingerprint: 'checks-one-contract-v1',
      target: 'snapshot',
      evaluate: async () => Promise.resolve([]),
    });
    const changed = defineHashedValidationRule({
      ruleId: 'test.rule',
      ruleVersion: '1',
      semanticFingerprint: 'checks-two-contracts-v1',
      target: 'snapshot',
      evaluate: () => [],
    });
    const changedTarget = defineHashedValidationRule({
      ruleId: 'test.rule',
      ruleVersion: '1',
      semanticFingerprint: 'checks-one-contract-v1',
      target: 'entries',
      evaluate: () => [],
    });

    expect(sameSemanticsDifferentFunction.definitionHash).toBe(first.definitionHash);
    expect(changed.definitionHash).not.toBe(first.definitionHash);
    expect(changedTarget.definitionHash).not.toBe(first.definitionHash);

    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'v1',
      rules: [{ definition: first, severity: 'error' }],
    });
    const changedRegistry = createValidationRulesetRegistry({
      rulesetVersion: 'v1',
      rules: [{ definition: changed, severity: 'error' }],
    });
    expect(changedRegistry.descriptor.manifestHash)
      .not.toBe(registry.descriptor.manifestHash);
    expect(() => assertValidationRulesetDescriptor(registry, changedRegistry.descriptor))
      .toThrow(ValidationRulesetIntegrityError);
  });

  it('binds severity, target, definition hash and ordinal into the manifest hash', () => {
    const descriptor = createValidationRulesetDescriptor({
      rulesetVersion: 'v1',
      rules: [{
        ordinal: 0,
        ruleId: 'test.rule',
        ruleVersion: '1',
        definitionHash: 'a'.repeat(64),
        severity: 'warning',
        target: 'entries',
      }],
    });
    expect(descriptor.manifestHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(descriptor.rules[0]?.definitionHash).toBe('a'.repeat(64));
    const envelope = validationRulesetDescriptorCodec.encode(descriptor);
    expect(validationRulesetDescriptorCodec.decode(envelope).data).toEqual(descriptor);
    expect(validationRulesetDescriptorCodec.decode({
      ...envelope,
      envelopeExtension: true,
      data: { ...envelope.data, descriptorExtension: true },
    })).toEqual(envelope);
    expect(validationRulesetDescriptorCodec.safeDecode({
      ...envelope,
      schemaVersion: 2,
    }).success).toBe(false);
  });

  it('fails closed when an executable definition drifts from its descriptor', () => {
    const original = defineHashedValidationRule({
      ruleId: 'test.rule',
      ruleVersion: '1',
      semanticFingerprint: 'original-semantics-v1',
      target: 'snapshot',
      evaluate: () => [],
    });
    const replacement = defineHashedValidationRule({
      ruleId: 'test.rule',
      ruleVersion: '1',
      semanticFingerprint: 'replacement-semantics-v1',
      target: 'snapshot',
      evaluate: () => [],
    });
    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'v1',
      rules: [{ definition: original, severity: 'error' }],
    });
    const forged = {
      ...registry,
      rules: [{ ...registry.rules[0], definition: replacement }],
    };

    expect(() => assertValidationRulesetRegistryIntegrity(forged))
      .toThrow(ValidationRulesetIntegrityError);
  });

  it('binds one in-process implementation to each explicit rule identity', () => {
    const first = defineHashedValidationRule({
      ruleId: 'test.process-identity',
      ruleVersion: '1',
      semanticFingerprint: 'one-reviewed-contract-v1',
      target: 'snapshot',
      evaluate: () => [],
    });
    const differentFunction = defineHashedValidationRule({
      ruleId: 'test.process-identity',
      ruleVersion: '1',
      semanticFingerprint: 'one-reviewed-contract-v1',
      target: 'snapshot',
      evaluate: async () => [],
    });

    createValidationRulesetRegistry({
      rulesetVersion: 'first',
      rules: [{ definition: first, severity: 'error' }],
    });
    expect(() => createValidationRulesetRegistry({
      rulesetVersion: 'second',
      rules: [{ definition: differentFunction, severity: 'error' }],
    })).toThrow(ValidationRulesetIntegrityError);
  });

  it('requires an explicit bounded semantic fingerprint', () => {
    expect(() => defineHashedValidationRule({
      ruleId: 'test.rule',
      ruleVersion: '1',
      semanticFingerprint: '',
      target: 'snapshot',
      evaluate: () => [],
    })).toThrow();
  });
});
