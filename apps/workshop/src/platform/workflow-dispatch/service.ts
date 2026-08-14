import 'server-only';

import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import { withWorkshopDb } from '@/platform/database/server';
import {
  WORKSHOP_PUBLICATION_DISPATCH_MAX_BACKOFF_SECONDS,
  WORKSHOP_VALIDATION_DISPATCH_MAX_BACKOFF_SECONDS,
  WORKSHOP_WORKFLOW_DISPATCH_BATCH_SIZE,
  WORKSHOP_WORKFLOW_DISPATCH_CONCURRENCY,
  WORKSHOP_WORKFLOW_DISPATCH_STALE_SECONDS,
  WORKSHOP_WORKFLOW_PROVIDER_TIMEOUT_SECONDS,
  workshopWorkflowDispatchBackoffSeconds,
} from '@/platform/maintenance';

import {
  workshopWorkflowDispatchFailureDataSchemaV1,
  workshopWorkflowDispatchMaintenanceExecutionSchemaV1,
  type WorkshopWorkflowDispatchFailure,
  type WorkshopWorkflowDispatchMaintenanceExecution,
  type WorkshopWorkflowDispatchProvider,
  type WorkshopWorkflowDispatchWork,
} from './contract';
import {
  createDrizzleWorkshopWorkflowDispatchPersistence,
  type WorkshopWorkflowDispatchClaim,
  type WorkshopWorkflowDispatchPersistence,
  type WorkshopWorkflowDispatchReconciliation,
} from './persistence';

export type WorkshopWorkflowDispatchTarget =
  | Readonly<{ kind: 'validation'; validationRunId: string }>
  | Readonly<{ kind: 'publication'; releasePublicationId: string }>;

export interface WorkshopWorkflowDispatchService {
  dispatch(target: WorkshopWorkflowDispatchTarget): Promise<Readonly<{
    claimed: boolean;
    acknowledged: boolean;
  }>>;
  runMaintenance(
    limit?: number,
  ): Promise<WorkshopWorkflowDispatchMaintenanceExecution>;
  assertReady(): Promise<void>;
}

export type WorkshopWorkflowDispatchTransactionRunner<Transaction> = <Result>(
  operation: (transaction: Transaction) => Promise<Result>,
) => Promise<Result>;

export type CreateWorkshopWorkflowDispatchServiceOptions<Transaction> = Readonly<{
  persistence: WorkshopWorkflowDispatchPersistence<Transaction>;
  provider: WorkshopWorkflowDispatchProvider;
  runTransaction: WorkshopWorkflowDispatchTransactionRunner<Transaction>;
  random?: () => number;
  now?: () => Date;
}>;

function transientProviderFailure(): WorkshopWorkflowDispatchFailure {
  return workshopWorkflowDispatchFailureDataSchemaV1.parse({
    code: 'provider_temporarily_unavailable',
    classification: 'transient_provider',
    retryable: true,
  });
}

function reconciliationFailure(
  code: 'provider_run_failed_before_claim' | 'provider_run_completed_before_claim',
): WorkshopWorkflowDispatchFailure {
  return workshopWorkflowDispatchFailureDataSchemaV1.parse({
    code,
    classification: 'provider_reconciliation',
    retryable: true,
  });
}

function reconciliationDeadlineFailure(): WorkshopWorkflowDispatchFailure {
  return workshopWorkflowDispatchFailureDataSchemaV1.parse({
    code: 'provider_status_unavailable',
    classification: 'provider_reconciliation',
    retryable: true,
  });
}

function providerContractFailure(): WorkshopWorkflowDispatchFailure {
  return workshopWorkflowDispatchFailureDataSchemaV1.parse({
    code: 'provider_contract_invalid',
    classification: 'terminal_contract',
    retryable: false,
  });
}

function maximumBackoffSeconds(work: WorkshopWorkflowDispatchWork): number {
  return work.kind === 'validation'
    ? WORKSHOP_VALIDATION_DISPATCH_MAX_BACKOFF_SECONDS
    : WORKSHOP_PUBLICATION_DISPATCH_MAX_BACKOFF_SECONDS;
}

function hasCanonicalWorkflowRunId(value: unknown): value is string {
  return typeof value === 'string'
    && value.length >= 1
    && value.length <= 512
    && value === value.trim();
}

async function withTimeout<Result>(operation: Promise<Result>): Promise<Result> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(new Error('Workshop workflow provider timed out')),
      WORKSHOP_WORKFLOW_PROVIDER_TIMEOUT_SECONDS * 1_000,
    );
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

async function mapConcurrent<Value, Result>(
  values: readonly Value[],
  operation: (value: Value) => Promise<Result>,
): Promise<readonly Result[]> {
  const results = new Map<number, Result>();
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(WORKSHOP_WORKFLOW_DISPATCH_CONCURRENCY, values.length) },
    async () => {
      while (cursor < values.length) {
        const index = cursor;
        cursor += 1;
        results.set(index, await operation(values[index]!));
      }
    },
  );
  await Promise.all(workers);
  return values.map((_value, index) => {
    if (!results.has(index)) {
      throw new Error(`Concurrent operation ${index} did not complete`);
    }
    return results.get(index)!;
  });
}

export function createWorkshopWorkflowDispatchService<Transaction>(
  options: CreateWorkshopWorkflowDispatchServiceOptions<Transaction>,
): WorkshopWorkflowDispatchService {
  const random = options.random ?? Math.random;
  const now = options.now ?? (() => new Date());

  async function claimTarget(
    target: WorkshopWorkflowDispatchTarget,
  ): Promise<WorkshopWorkflowDispatchClaim | null> {
    return options.runTransaction(async (transaction) => {
      const claims = target.kind === 'validation'
        ? await options.persistence.claimValidation(transaction, {
            validationRunId: target.validationRunId,
            limit: 1,
          })
        : await options.persistence.claimPublication(transaction, {
            releasePublicationId: target.releasePublicationId,
            limit: 1,
          });
      return claims[0] ?? null;
    });
  }

  async function settleFailure(
    claim: WorkshopWorkflowDispatchClaim,
    failure: WorkshopWorkflowDispatchFailure,
  ): Promise<Readonly<{ retried: boolean; failed: boolean }>> {
    const delaySeconds = workshopWorkflowDispatchBackoffSeconds(
      claim.dispatchAttemptCount,
      maximumBackoffSeconds(claim.work),
      random,
    );
    const validationDeadlineReached = claim.work.kind === 'validation'
      && claim.deadlineAt !== null
      && now().getTime() + delaySeconds * 1_000 >= claim.deadlineAt.getTime();
    if (!failure.retryable || validationDeadlineReached) {
      const failed = await options.runTransaction((transaction) => (
        claim.work.kind === 'validation'
          ? options.persistence.failValidation(transaction, claim, failure)
          : options.persistence.failPublication(transaction, claim, failure)
      ));
      return Object.freeze({ retried: false, failed });
    }
    const retried = await options.runTransaction(
      (transaction) => options.persistence.retry(
        transaction,
        claim,
        failure,
        delaySeconds,
      ),
    );
    return Object.freeze({ retried, failed: false });
  }

  async function dispatchClaim(claim: WorkshopWorkflowDispatchClaim): Promise<Readonly<{
    acknowledged: boolean;
    retried: boolean;
    failed: boolean;
  }>> {
    if (
      claim.work.kind === 'validation'
      && claim.deadlineAt !== null
      && claim.deadlineAt.getTime() <= now().getTime()
    ) {
      const settled = await settleFailure(claim, transientProviderFailure());
      return Object.freeze({ acknowledged: false, ...settled });
    }
    let started: Readonly<{ workflowRunId: string }>;
    try {
      started = await withTimeout(options.provider.start(claim.work));
    } catch {
      const settled = await settleFailure(claim, transientProviderFailure());
      return Object.freeze({ acknowledged: false, ...settled });
    }
    if (!hasCanonicalWorkflowRunId(started.workflowRunId)) {
      const settled = await settleFailure(claim, providerContractFailure());
      return Object.freeze({ acknowledged: false, ...settled });
    }

    const acknowledgement = await options.runTransaction(
      (transaction) => options.persistence.acknowledge(
        transaction,
        claim,
        started.workflowRunId,
      ),
    );
    // A Workflow may win the first-step fence before this acknowledgement, or
    // another provider run may have lost it. Either way, never rewrite a real
    // provider start as a failure.
    return Object.freeze({
      acknowledged: acknowledgement.status === 'acknowledged',
      retried: false,
      failed: false,
    });
  }

  async function reconcileCandidate(
    candidate: WorkshopWorkflowDispatchReconciliation,
  ): Promise<Readonly<{ reconciled: boolean; retried: boolean }>> {
    if (
      candidate.work.kind === 'validation'
      && candidate.deadlineAt !== null
      && candidate.deadlineAt.getTime() <= now().getTime()
    ) {
      const retried = await options.runTransaction(
        (transaction) => options.persistence.rescheduleAcknowledged(
          transaction,
          candidate,
          reconciliationDeadlineFailure(),
          1,
        ),
      );
      return Object.freeze({ reconciled: true, retried });
    }
    let status;
    try {
      status = await withTimeout(options.provider.readStatus(
        candidate.work,
        candidate.workflowRunId,
      ));
    } catch {
      return Object.freeze({ reconciled: false, retried: false });
    }
    if (status === 'pending' || status === 'running' || status === 'unknown') {
      return Object.freeze({ reconciled: true, retried: false });
    }
    const failure = status === 'completed'
      ? reconciliationFailure('provider_run_completed_before_claim')
      : reconciliationFailure('provider_run_failed_before_claim');
    const delaySeconds = workshopWorkflowDispatchBackoffSeconds(
      candidate.dispatchAttemptCount + 1,
      maximumBackoffSeconds(candidate.work),
      random,
    );
    const retried = await options.runTransaction(
      (transaction) => options.persistence.rescheduleAcknowledged(
        transaction,
        candidate,
        failure,
        delaySeconds,
      ),
    );
    return Object.freeze({ reconciled: true, retried });
  }

  return Object.freeze({
    async dispatch(target: WorkshopWorkflowDispatchTarget) {
      const claim = await claimTarget(target);
      if (claim === null) {
        return Object.freeze({ claimed: false, acknowledged: false });
      }
      const result = await dispatchClaim(claim);
      return Object.freeze({ claimed: true, acknowledged: result.acknowledged });
    },

    async runMaintenance(rawLimit = WORKSHOP_WORKFLOW_DISPATCH_BATCH_SIZE) {
      const limit = Math.max(1, Math.min(
        WORKSHOP_WORKFLOW_DISPATCH_BATCH_SIZE,
        Math.trunc(rawLimit),
      ));
      const reconciliationLimit = limit <= 1
        ? 1
        : Math.max(1, Math.floor(limit / 2));
      const candidates = await options.runTransaction(
        (transaction) => options.persistence.readReconciliationCandidates(
          transaction,
          reconciliationLimit,
        ),
      );
      const reconciliation = await mapConcurrent(candidates, reconcileCandidate);

      const remaining = Math.max(0, limit - candidates.length);
      const claims = remaining === 0
        ? []
        : await options.runTransaction(async (transaction) => {
            const validationLimit = Math.ceil(remaining / 2);
            const validation = await options.persistence.claimValidation(transaction, {
              validationRunId: null,
              limit: validationLimit,
            });
            const publication = await options.persistence.claimPublication(transaction, {
              releasePublicationId: null,
              limit: Math.max(0, remaining - validation.length),
            });
            return Object.freeze([...validation, ...publication]);
          });
      const dispatched = await mapConcurrent(claims, dispatchClaim);
      const backlog = await options.runTransaction(
        (transaction) => options.persistence.readBacklog(transaction),
      );
      return workshopWorkflowDispatchMaintenanceExecutionSchemaV1.parse({
        claimed: claims.length,
        dispatched: dispatched.filter((result) => result.acknowledged).length,
        reconciled: reconciliation.filter((result) => result.reconciled).length,
        retried: dispatched.filter((result) => result.retried).length
          + reconciliation.filter((result) => result.retried).length,
        failed: dispatched.filter((result) => result.failed).length,
        hasMore: backlog.hasMore,
        oldestDueAgeSeconds: backlog.oldestDueAgeSeconds,
        oldestAcknowledgedUnclaimedAgeSeconds:
          backlog.oldestAcknowledgedUnclaimedAgeSeconds,
      });
    },

    async assertReady() {
      const backlog = await options.runTransaction(
        (transaction) => options.persistence.readBacklog(transaction),
      );
      if (
        backlog.oldestDueAgeSeconds > WORKSHOP_WORKFLOW_DISPATCH_STALE_SECONDS
        || backlog.oldestAcknowledgedUnclaimedAgeSeconds
          > WORKSHOP_WORKFLOW_DISPATCH_STALE_SECONDS
      ) {
        throw new Error('Workshop workflow dispatch backlog is stale');
      }
    },
  });
}

export function createRuntimeWorkshopWorkflowDispatchService(
  provider: WorkshopWorkflowDispatchProvider,
  environment: Readonly<Record<string, string | undefined>> = process.env,
): WorkshopWorkflowDispatchService {
  const runTransaction = <Result>(
    operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  ) => withWorkshopDb(
    (database) => database.transaction(operation),
    environment,
  );
  return createWorkshopWorkflowDispatchService({
    persistence: createDrizzleWorkshopWorkflowDispatchPersistence(),
    provider,
    runTransaction,
  });
}
