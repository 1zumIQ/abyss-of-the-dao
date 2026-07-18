import { describe, expect, it, jest } from '@jest/globals';

import type { WorkshopActor } from '@/modules/identity/domain';
import { WorkshopValidationError } from '@/modules/validation/domain';

import { activeWorkshopValidationRuleset } from './active-ruleset';
import {
  encodeValidationExecutionReport,
  encodeValidationSnapshot,
  sha256CanonicalJson,
} from './canonical';
import type { FrozenWorkshopValidationCatalog } from './catalog';
import type {
  PersistedValidationRunRead,
  WorkshopValidationPersistence,
} from './persistence';
import { createValidationRulesetRegistry } from './registry';
import { createWorkshopValidationService } from './service';
import {
  createValidTrustedCatalog,
  createValidValidationSnapshot,
  validationTestIds,
} from './test-fixtures';
import { defineHashedValidationRule } from './types';
import { trustedCatalogSnapshotCodec } from '@/modules/resolution/domain';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aa0',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};

const claimToken = '01890d57-02d8-7cc1-98a1-123456789aa1';
const snapshot = createValidValidationSnapshot();
const encodedSnapshot = encodeValidationSnapshot(snapshot);
const trustedCatalog = trustedCatalogSnapshotCodec.encode(createValidTrustedCatalog());
const frozenCatalog: FrozenWorkshopValidationCatalog = {
  envelope: trustedCatalog,
  catalogHash: sha256CanonicalJson(trustedCatalog).sha256,
};

function persistenceMock(
  overrides: Partial<WorkshopValidationPersistence<null>>,
): WorkshopValidationPersistence<null> {
  const unused = () => Promise.reject(new Error('Unexpected persistence operation'));
  return {
    prepareRun: unused,
    claimRun: unused,
    renewRunClaim: unused,
    finalizeRun: unused,
    readRun: unused,
    beginSubmission: unused,
    loadSubmissionCandidate: unused,
    promoteSubmission: unused,
    ...overrides,
  } as WorkshopValidationPersistence<null>;
}

function persistedRun(
  report: Parameters<WorkshopValidationPersistence<null>['finalizeRun']>[1]['report'],
): PersistedValidationRunRead {
  return {
    validationRunId: validationTestIds.validationRunId,
    snapshotId: validationTestIds.snapshotId,
    draftId: validationTestIds.draftId,
    revision: snapshot.revision,
    snapshotHash: encodedSnapshot.snapshotHash,
    catalogHash: snapshot.catalogHash,
    rulesetVersion: report.rulesetVersion,
    rulesetManifestHash: report.rulesetManifestHash,
    status: report.status,
    createdAt: new Date('2026-07-18T00:00:00.000Z'),
    startedAt: new Date('2026-07-18T00:00:01.000Z'),
    completedAt: new Date('2026-07-18T00:00:02.000Z'),
    report,
    currentRevision: snapshot.revision,
    currentWorkflowStatus: 'draft',
    draftFrozen: false,
  };
}

function passingReport() {
  return {
    validationRunId: validationTestIds.validationRunId,
    snapshotId: validationTestIds.snapshotId,
    draftId: snapshot.draftId,
    revision: snapshot.revision,
    sourceDraftHash: snapshot.sourceDraftHash,
    snapshotHash: encodedSnapshot.snapshotHash,
    catalogHash: snapshot.catalogHash,
    rulesetVersion: activeWorkshopValidationRuleset.descriptor.rulesetVersion,
    rulesetManifestHash: activeWorkshopValidationRuleset.descriptor.manifestHash,
    status: 'completed' as const,
    findings: [],
    summary: {
      errorCount: 0,
      warningCount: 0,
      infoCount: 0,
      gate: 'passed' as const,
    },
  };
}

function submittedVersion(
  reportHash = encodeValidationExecutionReport(passingReport()).reportHash,
) {
  return {
    submissionId: '01890d57-02d8-7cc1-98a1-123456789aa2',
    packageRecordId: snapshot.packageRecordId,
    packageId: snapshot.packageId,
    workItemId: snapshot.workItemId,
    draftId: snapshot.draftId,
    revision: snapshot.revision,
    validationRunId: validationTestIds.validationRunId,
    snapshotHash: encodedSnapshot.snapshotHash,
    catalogHash: snapshot.catalogHash,
    rulesetVersion: activeWorkshopValidationRuleset.descriptor.rulesetVersion,
    rulesetManifestHash: activeWorkshopValidationRuleset.descriptor.manifestHash,
    reportHash,
    contentHash: 'e'.repeat(64),
    version: snapshot.draft.data.version,
    workItemStatus: 'awaiting_review' as const,
    submittedAt: '2026-07-18T00:00:03.000Z',
    changed: true,
  };
}

describe('Workshop validation service execution fences', () => {
  it('unwraps claim failures inside the transaction callback', async () => {
    let transactionObservedThrow = false;
    const evaluate = jest.fn(() => []);
    const persistence = persistenceMock({
      claimRun: async () => ({
        ok: false,
        code: 'VALIDATION_INFRASTRUCTURE_FAILED',
      }),
    });
    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'claim-fence-v1',
      rules: [{
        severity: 'error',
        definition: defineHashedValidationRule({
          ruleId: 'test.claim_fence',
          ruleVersion: '1',
          semanticFingerprint: 'claim-fence-v1',
          target: 'snapshot',
          evaluate,
        }),
      }],
    });
    const service = createWorkshopValidationService({
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry,
      runTransaction: async (operation) => {
        try {
          return await operation(null);
        } catch (error) {
          transactionObservedThrow = true;
          throw error;
        }
      },
      generateId: () => claimToken,
    });

    await expect(service.executeValidationRun(validationTestIds.validationRunId))
      .rejects.toMatchObject({ code: 'VALIDATION_INFRASTRUCTURE_FAILED' });
    expect(transactionObservedThrow).toBe(true);
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('finalizes a claimed run before consulting a failing current catalog', async () => {
    let finalized = false;
    const renewRunClaim = jest.fn<
      WorkshopValidationPersistence<null>['renewRunClaim']
    >(async (_transaction, claim) => ({
      ok: true as const,
      value: claim,
    }));
    const finalizeRun = jest.fn<
      WorkshopValidationPersistence<null>['finalizeRun']
    >(async (_transaction, record) => {
      finalized = true;
      return { ok: true as const, value: persistedRun(record.report) };
    });
    const persistence = persistenceMock({
      claimRun: async () => ({
        ok: true,
        value: {
          kind: 'claimed',
          value: {
            claim: {
              validationRunId: validationTestIds.validationRunId,
              claimToken,
              claimGeneration: 1,
            },
            snapshotId: validationTestIds.snapshotId,
            snapshotHash: encodedSnapshot.snapshotHash,
            rulesetVersion: activeWorkshopValidationRuleset.descriptor.rulesetVersion,
            rulesetManifestHash:
              activeWorkshopValidationRuleset.descriptor.manifestHash,
            snapshot,
          },
        },
      }),
      renewRunClaim,
      finalizeRun,
    });
    const service = createWorkshopValidationService({
      persistence,
      catalog: {
        async readCurrent() {
          expect(finalized).toBe(true);
          throw new WorkshopValidationError(
            'CATALOG_SNAPSHOT_FAILED',
            'Catalog is temporarily unavailable',
          );
        },
      },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
      generateId: () => claimToken,
    });

    await expect(service.executeValidationRun(validationTestIds.validationRunId))
      .rejects.toMatchObject({ code: 'CATALOG_SNAPSHOT_FAILED' });
    expect(finalizeRun).toHaveBeenCalledTimes(1);
    expect(renewRunClaim).toHaveBeenCalledTimes(
      activeWorkshopValidationRuleset.rules.length,
    );
  });

  it('never executes a new registry against a claimed legacy ruleset tuple', async () => {
    const evaluate = jest.fn(() => []);
    const registry = createValidationRulesetRegistry({
      rulesetVersion: 'current-v2',
      rules: [{
        severity: 'error',
        definition: defineHashedValidationRule({
          ruleId: 'test.current',
          ruleVersion: '2',
          semanticFingerprint: 'current-v2',
          target: 'snapshot',
          evaluate,
        }),
      }],
    });
    const finalizeRun = jest.fn<
      WorkshopValidationPersistence<null>['finalizeRun']
    >(async (_transaction, record) => ({
      ok: true as const,
      value: persistedRun(record.report),
    }));
    const renewRunClaim = jest.fn<
      WorkshopValidationPersistence<null>['renewRunClaim']
    >();
    const persistence = persistenceMock({
      claimRun: async () => ({
        ok: true,
        value: {
          kind: 'claimed',
          value: {
            claim: {
              validationRunId: validationTestIds.validationRunId,
              claimToken,
              claimGeneration: 4,
            },
            snapshotId: validationTestIds.snapshotId,
            snapshotHash: encodedSnapshot.snapshotHash,
            rulesetVersion: 'legacy-v1',
            rulesetManifestHash: 'e'.repeat(64),
            snapshot,
          },
        },
      }),
      renewRunClaim,
      finalizeRun,
    });
    const service = createWorkshopValidationService({
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry,
      runTransaction: (operation) => operation(null),
      generateId: () => claimToken,
    });

    await expect(service.executeValidationRun(validationTestIds.validationRunId))
      .resolves.toMatchObject({
        status: 'failed',
        report: {
          rulesetVersion: 'legacy-v1',
          rulesetManifestHash: 'e'.repeat(64),
          failure: { code: 'ruleset_integrity_failed' },
        },
      });
    expect(evaluate).not.toHaveBeenCalled();
    expect(renewRunClaim).not.toHaveBeenCalled();
    expect(finalizeRun).toHaveBeenCalledTimes(1);
  });
});

describe('Workshop validation service submission evidence', () => {
  const command = {
    schemaVersion: 1 as const,
    data: {
      draftId: validationTestIds.draftId,
      expectedRevision: snapshot.revision,
    },
  };
  const target = {
    actor,
    packageRecordId: snapshot.packageRecordId,
    packageId: snapshot.packageId,
    packageType: snapshot.packageType,
    ownerProfileId: actor.profileId,
    workItemId: snapshot.workItemId,
    draftId: snapshot.draftId,
    revision: snapshot.revision,
    sourceDraftHash: snapshot.sourceDraftHash,
    sourceDraftPayloadBytes: 1_024,
    prelockedUsageProfileIds: [actor.profileId],
  } as const;

  it('returns a newly persisted submission with its canonical passing report', async () => {
    const report = passingReport();
    const submission = submittedVersion();
    const promoteSubmission = jest.fn<
      WorkshopValidationPersistence<null>['promoteSubmission']
    >(async () => ({ ok: true, value: submission }));
    const persistence = persistenceMock({
      beginSubmission: async () => ({
        ok: true,
        value: { kind: 'locked', target },
      }),
      loadSubmissionCandidate: async () => ({
        ok: true,
        value: {
          target,
          validationRunId: validationTestIds.validationRunId,
          snapshotId: validationTestIds.snapshotId,
          snapshotHash: encodedSnapshot.snapshotHash,
          snapshot,
          rulesetVersion: report.rulesetVersion,
          rulesetManifestHash: report.rulesetManifestHash,
          reportHash: submission.reportHash,
          report,
          content: {
            envelope: { schemaVersion: 1, data: {} },
            contentHash: submission.contentHash,
            payloadBytes: 2,
            assetIds: [],
          },
        },
      }),
      promoteSubmission,
    });
    const service = createWorkshopValidationService({
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
      generateId: () => submission.submissionId,
    });

    await expect(service.promoteValidatedSubmission(actor, null, command))
      .resolves.toEqual({ outcome: 'submitted', submission, report });
    expect(promoteSubmission).toHaveBeenCalledTimes(1);
  });

  it('reads the immutable bound run when replaying an existing submission', async () => {
    const report = passingReport();
    const submission = { ...submittedVersion(), changed: false };
    const readRun = jest.fn<WorkshopValidationPersistence<null>['readRun']>(
      async () => ({ ok: true, value: persistedRun(report) }),
    );
    const persistence = persistenceMock({
      beginSubmission: async () => ({
        ok: true,
        value: { kind: 'replay', submission },
      }),
      readRun,
    });
    const service = createWorkshopValidationService({
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
    });

    await expect(service.promoteValidatedSubmission(actor, null, command))
      .resolves.toEqual({ outcome: 'submitted', submission, report });
    expect(readRun).toHaveBeenCalledWith(null, {
      actor,
      validationRunId: submission.validationRunId,
    });
  });

  it.each([
    [
      'canonical report hash',
      { reportHash: '0'.repeat(64) },
    ],
    [
      'validation identity',
      { revision: snapshot.revision + 1 },
    ],
  ] as const)('rejects a replay with a mismatched %s', async (_name, mismatch) => {
    const report = passingReport();
    const submission = {
      ...submittedVersion(),
      ...mismatch,
      changed: false,
    };
    const persistence = persistenceMock({
      beginSubmission: async () => ({
        ok: true,
        value: { kind: 'replay', submission },
      }),
      readRun: async () => ({ ok: true, value: persistedRun(report) }),
    });
    const service = createWorkshopValidationService({
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
    });

    await expect(service.promoteValidatedSubmission(actor, null, command))
      .rejects.toMatchObject({ code: 'VALIDATION_INFRASTRUCTURE_FAILED' });
  });
});
