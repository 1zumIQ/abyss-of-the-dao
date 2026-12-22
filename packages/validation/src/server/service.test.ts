import { canonicalJsonIdentity } from '@daoyuan/schema/canonical-json-identity';
import { defineRule, defineRuleset } from '@daoyuan/rule-engine/engine';
import type {
  ValidationRuleFindingV1,
} from '@daoyuan/rules/findings';
import type {
  ValidationSnapshotDataV3,
} from '@daoyuan/domain/submission/validation-snapshot';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopValidationError } from '@daoyuan/validation/domain';

import { EntryContentUnavailableError } from '@daoyuan/assets/server/entry-content-read-operations';
import { activeWorkshopValidationRuleset } from '@daoyuan/rules/submission';
import {
  encodeValidationExecutionReport,
  encodeValidationSnapshot,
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
  createValidScriptValidationDraft,
  createValidTrustedCatalog,
  createValidStoredValidationSnapshot,
  validationTestIds,
} from '@daoyuan/domain/submission/testing/validation-fixtures';
import { trustedCatalogSnapshotCodec } from '@daoyuan/domain/resolution/contracts';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aa0',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};

const generatedId = '01890d57-02d8-7cc1-98a1-123456789aa1';
afterEach(() => {
  vi.restoreAllMocks();
  installWorkshopFailureReporter(() => undefined);
});
const snapshot = createValidStoredValidationSnapshot();
const encodedSnapshot = encodeValidationSnapshot(snapshot);
const trustedCatalog = trustedCatalogSnapshotCodec.encode(createValidTrustedCatalog());
const catalogIdentity = canonicalJsonIdentity(trustedCatalog);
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
    beginExecution: unused,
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

const executionId = `validation-${validationTestIds.validationRunId}`;

function executionFixture(input: Readonly<{
  deadlineAt?: Date;
  snapshot?: typeof snapshot;
  rulesetVersion?: string;
}> = {}) {
  return {
    ok: true as const,
    value: {
      kind: 'active' as const,
      value: {
        validationRunId: validationTestIds.validationRunId,
        snapshotId: validationTestIds.snapshotId,
        snapshotHash: input.snapshot ? encodeValidationSnapshot(input.snapshot).snapshotHash : encodedSnapshot.snapshotHash,
        rulesetVersion: input.rulesetVersion ?? activeWorkshopValidationRuleset.rulesetVersion,
        snapshot: input.snapshot ?? snapshot,
        deadlineAt: input.deadlineAt ?? new Date('2999-07-18T00:03:00.000Z'),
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
  return canonicalJsonIdentity({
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
      generateId: () => generatedId,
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
    const generateId = vi.fn(() => generatedId);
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
      generateId: () => generatedId,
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
      generateId: () => generatedId,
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

  it('unwraps execution load failures inside the transaction callback', async () => {
    let transactionObservedThrow = false;
    const evaluate = vi.fn(() => []);
    const persistence = persistenceMock({
      beginExecution: async () => ({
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
      generateId: () => generatedId,
    });

    await expect(service.executeValidationAttempt(
      validationTestIds.validationRunId, executionId,
    )).rejects.toMatchObject({ code: 'VALIDATION_INFRASTRUCTURE_FAILED' });
    expect(transactionObservedThrow).toBe(true);
    expect(evaluate).not.toHaveBeenCalled();
  });

  it('leaves a retryable resource read failure for the next Workflow attempt', async () => {
    const scriptSnapshot = createValidStoredValidationSnapshot({ draft: createValidScriptValidationDraft() });
    const finalizeRun = vi.fn<WorkshopValidationPersistence<null>['finalizeRun']>();
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => ({
        read: () => Promise.reject(new EntryContentUnavailableError('Resource temporarily unavailable')),
      }),
      persistence: persistenceMock({
        beginExecution: async () => executionFixture({ snapshot: scriptSnapshot }),
        finalizeRun,
      }),
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
    });

    await expect(service.executeValidationAttempt(validationTestIds.validationRunId, executionId, 1, false))
      .resolves.toEqual({ kind: 'retry', cause: expect.any(EntryContentUnavailableError) });
    expect(finalizeRun).not.toHaveBeenCalled();
  });

  it.each([
    ['settlement', 'settleValidationRun', false, 'rule_execution_failed'],
    ['expired deadline', 'executeValidationAttempt', true, 'rule_execution_timed_out'],
  ] as const)('reports %s without inventing a rule timeout', async (
    _reason, operation, expired, code,
  ) => {
    const finalizeRun: WorkshopValidationPersistence<null>['finalizeRun'] = async (_transaction, record) => ({
      ok: true,
      value: persistedRun(record.report),
    });
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence: persistenceMock({
        beginExecution: async () => executionFixture(expired ? { deadlineAt: new Date(0) } : {}),
        finalizeRun,
      }),
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
      generateId: () => generatedId,
    });

    await expect(service[operation](
      validationTestIds.validationRunId,
      executionId,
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
    ['beginExecution', 'validation_execution'],
    ['finalizeRun', 'validation_finalize'],
  ] as const)('preserves and reports %s errors even when later settlement succeeds', async (
    operation, phase,
  ) => {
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
      beginExecution: async () => executionFixture(),
      finalizeRun: async (_transaction, record) => ({ ok: true, value: persistedRun(record.report) }),
    });
    vi.spyOn(persistence, operation).mockRejectedValueOnce(error);
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (callback) => callback(null),
      generateId: () => generatedId,
    });

    await expect(service.executeValidationAttempt(
      validationTestIds.validationRunId, executionId, 2, false,
    )).rejects.toBe(error);
    await expect(service.settleValidationRun(
      validationTestIds.validationRunId, executionId,
    )).resolves.toMatchObject({
      kind: 'settled',
      run: { report: { failure: { code: 'rule_execution_failed', retryable: false } } },
    });
    expect(failures).toMatchObject([{
      boundary: 'workflow',
      subsystem: 'validation',
      operation: 'execute_validation',
      // The run is the work item; the Workflow instance and step attempt stay distinct.
      executionId,
      workItemId: validationTestIds.validationRunId,
      attempt: 2,
      error: { phase, classification: 'database_connection', code: '08006' },
    }]);
    expect(failures[0]).not.toHaveProperty('actionId');
    expect(JSON.stringify(failures)).not.toContain(privateDetail);
  });

  it('leaves a final attempt failure to the Workflow step that reports it', async () => {
    const reportFailure = vi.fn();
    installWorkshopFailureReporter(reportFailure);
    const error = new Error('Database is unavailable');
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence: persistenceMock({ beginExecution: async () => { throw error; } }),
      catalog: { readCurrent: async () => frozenCatalog },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (callback) => callback(null),
      generateId: () => generatedId,
    });

    await expect(service.executeValidationAttempt(
      validationTestIds.validationRunId, executionId, 3, true,
    )).rejects.toBe(error);
    await expect(service.settleValidationRun(
      validationTestIds.validationRunId, executionId, 3, true,
    )).rejects.toBe(error);
    expect(reportFailure).not.toHaveBeenCalled();
  });

  it('retains an observed rule timeout and rule identity on the last attempt', async () => {
    const reportFailure = vi.fn();
    installWorkshopFailureReporter(reportFailure);
    const test = makeTestRunner();
    let ruleStarted!: () => void;
    const started = new Promise<void>((resolve) => { ruleStarted = resolve; });
    const rule = defineRule<ValidationSnapshotDataV3, ValidationRuleFindingV1>({
      ruleId: 'test.slow-rule',
      ruleVersion: '1',
      target: 'snapshot',
      evaluate: () => {
        ruleStarted();
        return new Promise(() => {});
      },
    });
    const registry = defineRuleset({
      rulesetVersion: 'test-v1',
      rules: [{ definition: rule, severity: 'error' }],
    });
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence: persistenceMock({
        beginExecution: async () => executionFixture({ rulesetVersion: registry.rulesetVersion }),
        finalizeRun: async (_transaction, record) => ({ ok: true, value: persistedRun(record.report) }),
      }),
      catalog: { readCurrent: async () => frozenCatalog },
      registry,
      runTransaction: (callback) => callback(null),
      generateId: () => generatedId,
      runner: test.runner,
    });

    const attempt = service.executeValidationAttempt(
      validationTestIds.validationRunId, executionId, 3, true,
    );
    await started;
    await test.advance('5 seconds');

    await expect(attempt).resolves.toMatchObject({
      kind: 'settled',
      run: { report: { failure: {
        code: 'rule_execution_timed_out', failedRuleId: 'test.slow-rule', retryable: false,
        message: expect.any(String),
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
        executionId,
        workItemId: validationTestIds.validationRunId,
        attempt: 3,
        retryable: false,
        errorProjection: expect.objectContaining({
          durationMs: 5_000,
          counters: expect.objectContaining({ ruleCount: 1, completedRuleCount: 0, entryCount: 1 }),
        }),
      }),
      undefined,
    );
    await test.dispose();
  });

  it('settles a committed result without consulting the current catalog', async () => {
    const finalizeRun = vi.fn<
      WorkshopValidationPersistence<null>['finalizeRun']
    >(async (_transaction, record) => ({ ok: true as const, value: persistedRun(record.report) }));
    const readCurrent = vi.fn(async (): Promise<FrozenWorkshopValidationCatalog> => {
      throw new WorkshopValidationError(
        'CATALOG_SNAPSHOT_FAILED',
        'Catalog is temporarily unavailable',
      );
    });
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence: persistenceMock({
        beginExecution: async () => executionFixture(),
        finalizeRun,
      }),
      catalog: { readCurrent },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
      generateId: () => generatedId,
    });

    await expect(service.executeValidationAttempt(
      validationTestIds.validationRunId, executionId,
    )).resolves.toEqual({
      kind: 'settled',
      run: {
        validationRunId: validationTestIds.validationRunId,
        status: 'completed',
        report: passingReport(),
      },
    });
    expect(finalizeRun).toHaveBeenCalledTimes(1);
    expect(readCurrent).not.toHaveBeenCalled();
  });

  it('returns an already settled run without consulting the current catalog', async () => {
    const readCurrent = vi.fn(async (): Promise<FrozenWorkshopValidationCatalog> => {
      throw new WorkshopValidationError(
        'CATALOG_SNAPSHOT_FAILED',
        'Catalog is temporarily unavailable',
      );
    });
    const report = passingReport();
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence: persistenceMock({
        beginExecution: async () => ({
          ok: true as const,
          value: { kind: 'settled' as const, run: { ...persistedRun(report), currentRevision: snapshot.revision + 1 } },
        }),
      }),
      catalog: { readCurrent },
      registry: activeWorkshopValidationRuleset,
      runTransaction: (operation) => operation(null),
      generateId: () => generatedId,
    });

    await expect(service.settleValidationRun(
      validationTestIds.validationRunId, executionId,
    )).resolves.toEqual({
      kind: 'settled',
      run: { validationRunId: validationTestIds.validationRunId, status: 'completed', report },
    });
    expect(readCurrent).not.toHaveBeenCalled();
  });

  it('never executes a new registry against a legacy ruleset tuple', async () => {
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
    const persistence = persistenceMock({
      beginExecution: async () => executionFixture({ rulesetVersion: 'legacy-v1' }),
      finalizeRun,
    });
    const service = createWorkshopValidationService({
      createEntryContentResolver: () => unusedEntryContent,
      persistence,
      catalog: { readCurrent: async () => frozenCatalog },
      registry,
      runTransaction: (operation) => operation(null),
      generateId: () => generatedId,
    });

    await expect(service.executeValidationAttempt(
      validationTestIds.validationRunId, executionId,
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
    baseReleaseId: null,
    sourceDraftPayloadBytes: 1_024,
    lockedUsageLedgers: [{ profileId: actor.profileId, unpublishedContentBytes: 1_024 }],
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
            data: {} as never,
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
