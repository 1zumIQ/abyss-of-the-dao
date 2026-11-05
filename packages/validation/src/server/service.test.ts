import { defineRule, defineRuleset } from '@daoyuan/rule-engine/engine';
import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import type {
  ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopValidationError } from '@daoyuan/validation/domain';

import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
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
import {
  createWorkshopValidationService,
} from './service';
import { WorkshopValidationAdmissionError } from './admission-error';
import {
  createValidTrustedCatalog,
  createValidStoredValidationSnapshot,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { trustedCatalogSnapshotCodec } from '@daoyuan/domain/resolution';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aa0',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};

const claimToken = '01890d57-02d8-7cc1-98a1-123456789aa1';
afterEach(() => {
  vi.restoreAllMocks();
  installWorkshopFailureReporter(() => undefined);
});
const snapshot = createValidStoredValidationSnapshot();
const encodedSnapshot = encodeValidationSnapshot(snapshot);
const trustedCatalog = trustedCatalogSnapshotCodec.encode(createValidTrustedCatalog());
const catalogIdentity = sha256CanonicalJson(trustedCatalog);
const frozenCatalog: FrozenWorkshopValidationCatalog = {
  envelope: trustedCatalog,
  catalogHash: catalogIdentity.sha256,
  canonicalBytes: Buffer.byteLength(catalogIdentity.canonicalJson, 'utf8'),
};

function persistenceMock<Transaction = null>(
  overrides: Partial<WorkshopValidationPersistence<Transaction>>,
): WorkshopValidationPersistence<Transaction> {
  const unused = () => Promise.reject(new Error('Unexpected persistence operation'));
  return {
    admitRunPreparation: unused,
    prepareRun: unused,
    claimRun: unused,
    claimRunForRecovery: unused,
    renewRunClaim: unused,
    releaseRunClaim: unused,
    finalizeRun: unused,
    readRun: unused,
    beginSubmission: unused,
    loadSubmissionCandidate: unused,
    promoteSubmission: unused,
    ...overrides,
  } as WorkshopValidationPersistence<Transaction>;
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
    status: report.status,
    createdAt: new Date('2026-07-18T00:00:00.000Z'),
    startedAt: new Date('2026-07-18T00:00:01.000Z'),
    completedAt: new Date('2026-07-18T00:00:02.000Z'),
    reportHash: encodeValidationExecutionReport(report).reportHash,
    report,
    currentRevision: snapshot.revision,
    currentWorkflowStatus: 'draft',
    draftFrozen: false,
  };
}

function queuedPersistedRun(
  rulesetVersion: string,
): PersistedValidationRunRead {
  return {
    validationRunId: validationTestIds.validationRunId,
    snapshotId: validationTestIds.snapshotId,
    draftId: validationTestIds.draftId,
    revision: snapshot.revision,
    snapshotHash: encodedSnapshot.snapshotHash,
    catalogHash: snapshot.catalogHash,
    rulesetVersion,
    status: 'queued',
    createdAt: new Date('2026-07-18T00:00:00.000Z'),
    startedAt: null,
    completedAt: null,
    reportHash: null,
    report: null,
    currentRevision: snapshot.revision,
    currentWorkflowStatus: 'draft',
    draftFrozen: false,
  };
}

function claimedFixture(input: Readonly<{
  workflowRunId: string;
  attemptCount?: number;
  canRetry?: boolean;
  deadlineAt?: Date;
  kind?: 'claimed' | 'exhausted';
  rulesetVersion?: string;
}>) {
  const rulesetVersion = input.rulesetVersion
    ?? activeWorkshopValidationRuleset.rulesetVersion;
  const attemptCount = input.attemptCount ?? 1;
  const run: PersistedValidationRunRead = {
    ...queuedPersistedRun(rulesetVersion),
    status: 'running',
    startedAt: new Date('2026-07-18T00:00:01.000Z'),
  };
  return {
    ok: true as const,
    value: {
      kind: input.kind ?? 'claimed' as const,
      value: {
        claim: {
          validationRunId: validationTestIds.validationRunId,
          workflowRunId: input.workflowRunId,
          claimToken,
          claimGeneration: attemptCount,
        },
        run,
        snapshotId: validationTestIds.snapshotId,
        snapshotHash: encodedSnapshot.snapshotHash,
        rulesetVersion,
        snapshot,
        attemptCount,
        canRetry: input.canRetry ?? attemptCount < 3,
        deadlineAt: input.deadlineAt
          ?? new Date('2999-07-18T00:03:00.000Z'),
      },
    },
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
    rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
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

function additiveCurrentVersionReportHash(
  report: ReturnType<typeof passingReport>,
): string {
  const encoded = encodeValidationExecutionReport(report);
  return sha256CanonicalJson({
    ...encoded.envelope,
    envelopeExtension: true,
    data: {
      ...encoded.envelope.data,
      reportExtension: true,
    },
  }).sha256;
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
    rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
    reportHash,
    contentHash: 'e'.repeat(64),
    version: snapshot.draft.data.version,
    workItemStatus: 'awaiting_review' as const,
    submittedAt: '2026-07-18T00:00:03.000Z',
    changed: true,
  };
}


/** The default fixtures hold no Regex/script entries, so runs read no resources. */
const unusedEntryContent = {
  read: () => Promise.reject(new Error('The validation fixture has no entry content')),
};

describe('Workshop validation service execution fences', () => {
  it.each([
    ['admitRunPreparation', 'validation_admission'],
    ['readCurrent', 'catalog_snapshot'],
    ['prepareRun', 'validation_snapshot'],
  ] as const)('retains the original %s failure and its phase', async (operation, phase) => {
    const error = new WorkshopValidationError('VALIDATION_INFRASTRUCTURE_FAILED', 'Private persistence detail');
    const persistence = persistenceMock({
      admitRunPreparation: async (_transaction, identity) => ({
        ok: true,
        value: { kind: 'admitted', ...identity },
      }),
      prepareRun: async () => { throw error; },
    });
    if (operation === 'admitRunPreparation') {
      vi.spyOn(persistence, operation).mockRejectedValue(error);
    }
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence,
      catalog: {
        readCurrent: async () => {
          if (operation === 'readCurrent') throw error;
          return frozenCatalog;
        },
      },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (callback) => callback(null),
    });

    await expect(service.prepareValidationRun(actor, null, {
      schemaVersion: 1,
      data: { draftId: snapshot.draftId, expectedRevision: snapshot.revision },
    })).rejects.toBe(error);
    expect(readWorkshopFailurePhase(error)).toMatchObject({ phase, durationMs: expect.any(Number) });
  });

  it('admits the exact identity before snapshot preparation work', async () => {
    const order: string[] = [];
    const queued = queuedPersistedRun(
      activeWorkshopValidationRuleset.rulesetVersion,
    );
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence: persistenceMock({
        admitRunPreparation: async (_transaction, identity) => {
          order.push('admission');
          return {
            ok: true,
            value: { kind: 'admitted' as const, ...identity },
          };
        },
        prepareRun: async () => {
          order.push('prepare');
          return {
            ok: true,
            value: {
              validationRunId: validationTestIds.validationRunId,
              created: true,
              run: queued,
            },
          };
        },
      }),
      catalog: {
        readCurrent: async () => {
          order.push('catalog');
          return frozenCatalog;
        },
      },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
      generateId: () => claimToken,
    });

    await expect(service.prepareValidationRun(actor, null, {
      schemaVersion: 1,
      data: {
        draftId: validationTestIds.draftId,
        expectedRevision: snapshot.revision,
      },
    })).resolves.toMatchObject({
      validationRunId: validationTestIds.validationRunId,
      created: true,
      run: { status: 'queued' },
    });
    expect(order).toEqual(['admission', 'catalog', 'prepare']);
  });

  it('returns an exact reusable run without entering snapshot preparation', async () => {
    const queued = queuedPersistedRun(
      activeWorkshopValidationRuleset.rulesetVersion,
    );
    const prepareRun = vi.fn();
    const generateId = vi.fn(() => claimToken);
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence: persistenceMock({
        admitRunPreparation: async (_transaction, identity) => (
          identity.catalogHash === undefined
            ? {
                ok: true,
                value: { kind: 'catalog_required' as const },
              }
            : {
                ok: true,
                value: {
                  kind: 'reused' as const,
                  prepared: {
                    validationRunId: validationTestIds.validationRunId,
                    created: false,
                    run: queued,
                  },
                },
              }
        ),
        prepareRun,
      }),
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
      generateId,
    });

    await expect(service.prepareValidationRun(actor, null, {
      schemaVersion: 1,
      data: {
        draftId: validationTestIds.draftId,
        expectedRevision: snapshot.revision,
      },
    })).resolves.toMatchObject({
      validationRunId: validationTestIds.validationRunId,
      created: false,
      run: { status: 'queued' },
    });
    expect(prepareRun).not.toHaveBeenCalled();
    expect(generateId).not.toHaveBeenCalled();
  });

  it('converges concurrent exact requests on one creation and admission', async () => {
    type AdmissionTransaction = { releaseAdmission?: () => void };
    const queued = queuedPersistedRun(
      activeWorkshopValidationRuleset.rulesetVersion,
    );
    let persisted: PersistedValidationRunRead | null = null;
    let acceptedCount = 0;
    let releasePrevious = Promise.resolve();
    const persistence = persistenceMock<AdmissionTransaction>({
      async admitRunPreparation(transaction, identity) {
        if (transaction.releaseAdmission === undefined) {
          const previous = releasePrevious;
          let release: () => void = () => {};
          releasePrevious = new Promise<void>((resolve) => {
            release = resolve;
          });
          await previous;
          transaction.releaseAdmission = release;
        }
        if (persisted !== null) {
          if (identity.catalogHash === undefined) {
            return {
              ok: true,
              value: { kind: 'catalog_required' as const },
            };
          }
          transaction.releaseAdmission();
          transaction.releaseAdmission = undefined;
          return {
            ok: true,
            value: {
              kind: 'reused',
              prepared: {
                validationRunId: persisted.validationRunId,
                created: false,
                run: persisted,
              },
            },
          };
        }
        return {
          ok: true,
          value: { kind: 'admitted', ...identity },
        };
      },
      async prepareRun(transaction) {
        acceptedCount += 1;
        persisted = queued;
        transaction.releaseAdmission?.();
        transaction.releaseAdmission = undefined;
        return {
          ok: true,
          value: {
            validationRunId: queued.validationRunId,
            created: true,
            run: queued,
          },
        };
      },
    });
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: async (operation) => operation({}),
      generateId: () => claimToken,
    });
    const command = {
      schemaVersion: 1,
      data: {
        draftId: validationTestIds.draftId,
        expectedRevision: snapshot.revision,
      },
    } as const;

    const [first, second] = await Promise.all([
      service.prepareValidationRun(actor, {}, command),
      service.prepareValidationRun(actor, {}, command),
    ]);
    expect([first.created, second.created].sort()).toEqual([false, true]);
    expect(first.validationRunId).toBe(second.validationRunId);
    expect(acceptedCount).toBe(1);
  });

  it('returns a retryable admission error without reading the catalog', async () => {
    const readCurrent = vi.fn(async () => frozenCatalog);
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence: persistenceMock({
        admitRunPreparation: async () => ({
          ok: false,
          code: 'VALIDATION_INFRASTRUCTURE_FAILED',
          retryAfterSeconds: 60,
        }),
      }),
      catalog: { readCurrent },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
      generateId: () => claimToken,
    });

    await expect(service.prepareValidationRun(actor, null, {
      schemaVersion: 1,
      data: {
        draftId: validationTestIds.draftId,
        expectedRevision: snapshot.revision,
      },
    })).rejects.toEqual(new WorkshopValidationAdmissionError(60));
    expect(readCurrent).not.toHaveBeenCalled();
  });

  it('unwraps claim failures inside the transaction callback', async () => {
    let transactionObservedThrow = false;
    const evaluate = vi.fn(() => []);
    const persistence = persistenceMock({
      claimRun: async () => ({
        ok: false,
        code: 'VALIDATION_INFRASTRUCTURE_FAILED',
      }),
    });
    const registry = defineRuleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      rulesetVersion: 'claim-fence-v1',
      rules: [{
        severity: 'error',
        definition: defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
          ruleId: 'test.claim_fence',
          ruleVersion: '1',
          target: 'snapshot',
          evaluate,
        }),
      }],
    });
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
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

    await expect(service.executeValidationAttempt(
      validationTestIds.validationRunId, 'validation:claim-fence',
    )).rejects.toMatchObject({ code: 'VALIDATION_INFRASTRUCTURE_FAILED' });
    expect(transactionObservedThrow).toBe(true);
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('releases a retryable failed attempt for the next durable step retry', async () => {
    const reportFailure = vi.fn();
    installWorkshopFailureReporter(reportFailure);
    const clock = vi.spyOn(performance, 'now').mockReturnValueOnce(0).mockReturnValue(15_000);
    const workflowRunId = 'validation:retryable-attempt';
    const releaseRunClaim = vi.fn<
      WorkshopValidationPersistence<null>['releaseRunClaim']
    >(async (_transaction, claim) => ({ ok: true, value: claim }));
    const finalizeRun = vi.fn<
      WorkshopValidationPersistence<null>['finalizeRun']
    >();
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence: persistenceMock({
        claimRun: async () => claimedFixture({ workflowRunId }),
        renewRunClaim: async () => ({
          ok: false,
          code: 'VALIDATION_INFRASTRUCTURE_FAILED',
        }),
        releaseRunClaim,
        finalizeRun,
      }),
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
      generateId: () => claimToken,
    });

    await expect(service.executeValidationAttempt(
      validationTestIds.validationRunId,
      workflowRunId,
    )).resolves.toMatchObject({
      kind: 'retry',
      run: { status: 'running' },
      retryAfterSeconds: 1,
    });
    expect(releaseRunClaim).toHaveBeenCalledOnce();
    expect(finalizeRun).not.toHaveBeenCalled();
    expect(reportFailure).toHaveBeenCalledWith(
      expect.objectContaining({ phase: 'complete' }),
      expect.objectContaining({
        level: 'warning',
        operation: 'run_validation_rules',
        executionId: workflowRunId,
        workItemId: validationTestIds.validationRunId,
        attempt: 1,
        retryable: true,
        errorProjection: expect.objectContaining({
          counters: expect.objectContaining({ completedRuleCount: 0 }),
        }),
      }),
      undefined,
    );
    clock.mockRestore();
  });

  it.each([
    ['settlement', 'settleValidationRun', 'claimed', false, 'rule_execution_failed'],
    ['exhausted attempts', 'executeValidationAttempt', 'exhausted', false, 'rule_execution_failed'],
    ['expired deadline', 'executeValidationAttempt', 'claimed', true, 'rule_execution_timed_out'],
  ] as const)('reports %s without inventing a rule timeout', async (
    _reason, operation, kind, expired, code,
  ) => {
    const workflowRunId = 'validation:final-attempt';
    const finalizeRun: WorkshopValidationPersistence<null>['finalizeRun'] = async (_transaction, record) => ({
      ok: true,
      value: persistedRun(record.report),
    });
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence: persistenceMock({
        claimRun: async () => claimedFixture({
          workflowRunId,
          attemptCount: 3,
          canRetry: false,
          kind,
          ...(expired ? { deadlineAt: new Date(0) } : {}),
        }),
        finalizeRun,
      }),
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
      generateId: () => claimToken,
    });

    await expect(service[operation](
      validationTestIds.validationRunId,
      workflowRunId,
    )).resolves.toMatchObject({
      kind: 'settled',
      run: {
        status: 'failed',
        report: {
          failure: {
            code,
            retryable: false,
          },
        },
      },
    });
  });

  it.each([
    ['claimRun', 'validation_claim'],
    ['finalizeRun', 'validation_finalize'],
  ] as const)('preserves and reports %s errors even when later settlement succeeds', async (
    operation, phase,
  ) => {
    const workflowRunId = 'validation:query-failure';
    const privateDetail = 'validation-database-detail-test-sentinel';
    const error = new Error(`Failed query: ${privateDetail}`, {
      cause: Object.assign(new Error(`Database connection details: ${privateDetail}`), { code: '08006' }),
    });
    const failures: SanitizedWorkshopFailure[] = [];
    installWorkshopFailureReporter((failureError, context) => {
      const failure = reportWorkshopServerFailure(failureError, 'cloudflare-worker', context, 'test');
      if (failure !== null) failures.push(failure);
      return failure;
    });
    const persistence = persistenceMock({
      claimRun: async () => claimedFixture({ workflowRunId }),
      finalizeRun: async (_transaction, record) => ({ ok: true, value: persistedRun(record.report) }),
    });
    vi.spyOn(persistence, operation).mockRejectedValueOnce(error);
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (callback) => callback(null),
      generateId: () => claimToken,
    });

    await expect(service.executeValidationAttempt(
      validationTestIds.validationRunId, workflowRunId, 2,
    )).rejects.toBe(error);
    await expect(service.settleValidationRun(
      validationTestIds.validationRunId, workflowRunId,
    )).resolves.toMatchObject({
      kind: 'settled',
      run: { report: { failure: { code: 'rule_execution_failed', retryable: false } } },
    });
    expect(failures).toMatchObject([{
      boundary: 'workflow',
      subsystem: 'validation',
      operation: 'execute_validation',
      // The run is the work item; the Workflow instance and step attempt stay distinct.
      executionId: workflowRunId,
      workItemId: validationTestIds.validationRunId,
      attempt: 2,
      error: { phase, classification: 'database_connection', code: '08006' },
    }]);
    expect(failures[0]).not.toHaveProperty('actionId');
    expect(JSON.stringify(failures)).not.toContain(privateDetail);
  });

  it('retains an observed rule timeout and rule identity on the last attempt', async () => {
    const reportFailure = vi.fn();
    installWorkshopFailureReporter(reportFailure);
    let elapsed = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => elapsed);
    const rule = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      ruleId: 'test.slow-rule',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: () => { elapsed = 6_000; return []; },
    });
    const registry = defineRuleset({
      rulesetVersion: 'test-v1',
      rules: [{ definition: rule, severity: 'error' }],
    });
    const workflowRunId = 'validation:last-rule-timeout';
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence: persistenceMock({
        claimRun: async () => claimedFixture({
          workflowRunId, attemptCount: 3, canRetry: false, rulesetVersion: registry.rulesetVersion,
        }),
        finalizeRun: async (_transaction, record) => ({ ok: true, value: persistedRun(record.report) }),
      }),
      catalog: { readCurrent: async () => frozenCatalog },
      registry,
      runTransaction: (callback) => callback(null),
      generateId: () => claimToken,
    });

    await expect(service.executeValidationAttempt(
      validationTestIds.validationRunId, workflowRunId,
    )).resolves.toMatchObject({
      kind: 'settled',
      run: { report: { failure: {
        code: 'rule_execution_timed_out', failedRuleId: 'test.slow-rule', retryable: false,
        message: expect.stringContaining('rule'),
      } } },
    });
    expect(reportFailure).toHaveBeenCalledWith(
      expect.objectContaining({
        ruleId: 'test.slow-rule',
        cause: expect.objectContaining({ name: 'ValidationRuleTimeoutError' }),
      }),
      expect.objectContaining({
        level: 'error',
        operation: 'run_validation_rules',
        executionId: workflowRunId,
        workItemId: validationTestIds.validationRunId,
        attempt: 3,
        retryable: false,
        errorProjection: expect.objectContaining({
          durationMs: 6_000,
          counters: expect.objectContaining({ ruleCount: 1, completedRuleCount: 0, entryCount: 1 }),
        }),
      }),
      undefined,
    );
  });

  it('finalizes a claimed run before consulting a failing current catalog', async () => {
    let finalized = false;
    const renewRunClaim = vi.fn<
      WorkshopValidationPersistence<null>['renewRunClaim']
    >(async (_transaction, claim) => ({
      ok: true as const,
      value: claim,
    }));
    const finalizeRun = vi.fn<
      WorkshopValidationPersistence<null>['finalizeRun']
    >(async (_transaction, record) => {
      finalized = true;
      return { ok: true as const, value: persistedRun(record.report) };
    });
    const persistence = persistenceMock({
      claimRun: async (_transaction, _validationRunId, workflowRunId) => ({
        ok: true,
        value: {
          kind: 'claimed',
          value: {
            claim: {
              validationRunId: validationTestIds.validationRunId,
              workflowRunId,
              claimToken,
              claimGeneration: 1,
            },
            run: queuedPersistedRun(
              activeWorkshopValidationRuleset.rulesetVersion,
            ),
            snapshotId: validationTestIds.snapshotId,
            snapshotHash: encodedSnapshot.snapshotHash,
            rulesetVersion: activeWorkshopValidationRuleset.rulesetVersion,
            snapshot,
            attemptCount: 1,
            canRetry: true,
            deadlineAt: new Date('2999-07-18T00:03:00.000Z'),
          },
        },
      }),
      renewRunClaim,
      finalizeRun,
    });
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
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

    await expect(service.executeValidationAttempt(
      validationTestIds.validationRunId, 'validation:catalog-failure',
    )).rejects.toMatchObject({ code: 'CATALOG_SNAPSHOT_FAILED' });
    expect(finalizeRun).toHaveBeenCalledTimes(1);
    expect(renewRunClaim).not.toHaveBeenCalled();
  });

  it('renews slow rules by lease budget and includes renewal transaction latency', async () => {
    let elapsed = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => elapsed);
    const renewalTimes: number[] = [];
    const registry = defineRuleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      rulesetVersion: 'slow-rules-v1',
      rules: Array.from({ length: 9 }, (_, index) => ({
        severity: 'error' as const,
        definition: defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
          ruleId: `test.slow.${index}`,
          ruleVersion: '1',
          target: 'snapshot',
          evaluate: () => { elapsed += 4_000; return []; },
        }),
      })),
    });
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence: persistenceMock({
        claimRun: async () => claimedFixture({ workflowRunId: 'validation:slow-rules', rulesetVersion: registry.rulesetVersion }),
        renewRunClaim: async (_transaction, claim) => {
          renewalTimes.push(elapsed);
          elapsed += 4_000;
          return { ok: true, value: claim };
        },
        finalizeRun: async (_transaction, record) => ({ ok: true, value: persistedRun(record.report) }),
      }),
      catalog: { readCurrent: async () => frozenCatalog },
      registry,
      runTransaction: operation => operation(null),
      generateId: () => claimToken,
    });
    await expect(service.executeValidationAttempt(validationTestIds.validationRunId, 'validation:slow-rules'))
      .resolves.toMatchObject({ kind: 'settled', run: { status: 'completed' } });
    expect(renewalTimes).toEqual([16_000, 32_000]);
  });

  it('never executes a new registry against a claimed legacy ruleset tuple', async () => {
    const evaluate = vi.fn(() => []);
    const registry = defineRuleset<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      rulesetVersion: 'current-v2',
      rules: [{
        severity: 'error',
        definition: defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
          ruleId: 'test.current',
          ruleVersion: '2',
          target: 'snapshot',
          evaluate,
        }),
      }],
    });
    const finalizeRun = vi.fn<
      WorkshopValidationPersistence<null>['finalizeRun']
    >(async (_transaction, record) => ({
      ok: true as const,
      value: persistedRun(record.report),
    }));
    const renewRunClaim = vi.fn<
      WorkshopValidationPersistence<null>['renewRunClaim']
    >();
    const persistence = persistenceMock({
      claimRun: async (_transaction, _validationRunId, workflowRunId) => ({
        ok: true,
        value: {
          kind: 'claimed',
          value: {
            claim: {
              validationRunId: validationTestIds.validationRunId,
              workflowRunId,
              claimToken,
              claimGeneration: 1,
            },
            run: queuedPersistedRun('legacy-v1'),
            snapshotId: validationTestIds.snapshotId,
            snapshotHash: encodedSnapshot.snapshotHash,
            rulesetVersion: 'legacy-v1',
            snapshot,
            attemptCount: 1,
            canRetry: true,
            deadlineAt: new Date('2999-07-18T00:03:00.000Z'),
          },
        },
      }),
      renewRunClaim,
      finalizeRun,
    });
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry,
      runTransaction: (operation) => operation(null),
      generateId: () => claimToken,
    });

    await expect(service.executeValidationAttempt(
      validationTestIds.validationRunId, 'validation:legacy-ruleset',
    )).resolves.toMatchObject({
      kind: 'settled',
      run: {
        status: 'failed',
        report: {
          rulesetVersion: 'legacy-v1',
          failure: { code: 'ruleset_integrity_failed' },
        },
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

  it.each([
    ['a successful promotion', undefined],
    ['a preparation failure', 'submission_prepare'],
    ['a catalog failure', 'catalog_snapshot'],
    ['a candidate failure', 'submission_candidate'],
    ['a promotion failure', 'submission_promote'],
  ] as const)('preserves submission evidence through %s', async (_case, phase) => {
    const report = passingReport();
    const submission = submittedVersion(additiveCurrentVersionReportHash(report));
    const promoteSubmission = vi.fn<
      WorkshopValidationPersistence<null>['promoteSubmission']
    >(async () => ({
      ok: true,
      value: { submission, cleanupOutboxIds: ['cleanup-outbox-id'] },
    }));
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
    const error = new WorkshopValidationError('VALIDATION_INFRASTRUCTURE_FAILED', 'Private submission detail');
    if (phase !== undefined && phase !== 'catalog_snapshot') {
      const operation = {
        submission_prepare: 'beginSubmission',
        submission_candidate: 'loadSubmissionCandidate',
        submission_promote: 'promoteSubmission',
      } as const;
      vi.spyOn(persistence, operation[phase]).mockRejectedValue(error);
    }
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence,
      catalog: {
        readCurrent: async () => {
          if (phase === 'catalog_snapshot') throw error;
          return frozenCatalog;
        },
      },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
      generateId: () => submission.submissionId,
    });

    const result = service.promoteValidatedSubmission(actor, null, command);
    if (phase !== undefined) {
      await expect(result).rejects.toBe(error);
      expect(readWorkshopFailurePhase(error)).toMatchObject({ phase, durationMs: expect.any(Number) });
      return;
    }
    await expect(result)
      .resolves.toEqual({
        outcome: { outcome: 'submitted', submission, report },
        cleanupOutboxIds: ['cleanup-outbox-id'],
      });
    expect(promoteSubmission).toHaveBeenCalledTimes(1);
  });

  it.each([false, true])('reads immutable submission replay evidence (lookup fails: %s)', async (lookupFails) => {
    const report = passingReport();
    const submission = { ...submittedVersion(), changed: false };
    const error = new Error('Private report lookup detail');
    const readRun = vi.fn<WorkshopValidationPersistence<null>['readRun']>(async () => {
      if (lookupFails) throw error;
      return { ok: true, value: persistedRun(report) };
    });
    const persistence = persistenceMock({
      beginSubmission: async () => ({
        ok: true,
        value: { kind: 'replay', submission },
      }),
      readRun,
    });
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
    });

    const result = service.promoteValidatedSubmission(actor, null, command);
    if (lookupFails) {
      await expect(result).rejects.toBe(error);
      expect(readWorkshopFailurePhase(error)).toMatchObject({
        phase: 'submission_prepare', durationMs: expect.any(Number),
      });
      return;
    }
    await expect(result)
      .resolves.toEqual({
        outcome: { outcome: 'submitted', submission, report },
        cleanupOutboxIds: [],
      });
    expect(readRun).toHaveBeenCalledWith(null, {
      actor,
      validationRunId: submission.validationRunId,
    });
  });

  it('replays a normalized report bound to its verified current-version wire hash', async () => {
    const report = passingReport();
    const reportHash = additiveCurrentVersionReportHash(report);
    const submission = {
      ...submittedVersion(reportHash),
      changed: false,
    };
    const persisted = {
      ...persistedRun(report),
      reportHash,
    };
    const persistence = persistenceMock({
      beginSubmission: async () => ({
        ok: true,
        value: { kind: 'replay', submission },
      }),
      readRun: async () => ({ ok: true, value: persisted }),
    });
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
    });

    await expect(service.promoteValidatedSubmission(actor, null, command))
      .resolves.toEqual({
        outcome: { outcome: 'submitted', submission, report },
        cleanupOutboxIds: [],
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
      createEntryContentResolver: () => unusedEntryContent,
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
    });

    const result = service.promoteValidatedSubmission(actor, null, command);
    await expect(result).rejects.toMatchObject({ code: 'VALIDATION_INFRASTRUCTURE_FAILED' });
    const error: unknown = await result.catch((failure: unknown) => failure);
    expect(readWorkshopFailurePhase(error).phase).toBe('submission_prepare');
  });
});
