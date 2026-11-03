import 'server-only';

import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  workshopWorkflowDispatchFailureDataSchemaV1,
  workshopWorkflowDispatchProviderResultSchema,
  type WorkshopWorkflowDispatchFailure,
  type WorkshopWorkflowDispatchProvider,
  type WorkshopWorkflowDispatchWork,
} from './contract';
import type {
  WorkshopWorkflowDispatchClaim,
  WorkshopWorkflowDispatchPersistence,
} from './persistence';
import { WORKSHOP_WORKFLOW_PROVIDER_TIMEOUT_SECONDS } from './policy';

export type WorkshopWorkflowDispatchTarget =
  | Readonly<{ kind: 'validation'; validationRunId: string }>
  | Readonly<{ kind: 'publication'; releasePublicationId: string }>
  | Readonly<{ kind: 'script_review'; attemptId: string }>;

type WorkshopWorkflowDispatchResult = Readonly<{
  claimed: boolean;
  acknowledged: boolean;
}>;

export interface WorkshopWorkflowDispatchService {
  /**
   * Dispatches exactly one explicitly addressed business target. This service
   * never scans, retries, or reconciles durable work on its own.
   */
  dispatch(target: WorkshopWorkflowDispatchTarget): Promise<WorkshopWorkflowDispatchResult>;
}

export type WorkshopWorkflowDispatchTransactionRunner<Transaction> = <Result>(
  operation: (transaction: Transaction) => Promise<Result>,
) => Promise<Result>;

type CreateWorkshopWorkflowDispatchServiceOptions<Transaction> = Readonly<{
  environment?: string;
  persistence: WorkshopWorkflowDispatchPersistence<Transaction>;
  provider: WorkshopWorkflowDispatchProvider;
  runTransaction: WorkshopWorkflowDispatchTransactionRunner<Transaction>;
  now?: () => Date;
}>;

function developmentPublicationUnsupportedFailure(): WorkshopWorkflowDispatchFailure {
  return workshopWorkflowDispatchFailureDataSchemaV1.parse({
    code: 'development_publication_unsupported',
    classification: 'terminal_environment',
    retryable: false,
  });
}

function transientProviderFailure(): WorkshopWorkflowDispatchFailure {
  return workshopWorkflowDispatchFailureDataSchemaV1.parse({
    code: 'provider_temporarily_unavailable',
    classification: 'transient_provider',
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

async function withTimeout<Result>(operation: Promise<Result>): Promise<Result> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () => reject(Object.assign(new Error('Workshop workflow provider timed out'), {
        timeoutMs: WORKSHOP_WORKFLOW_PROVIDER_TIMEOUT_SECONDS * 1_000,
      })),
      WORKSHOP_WORKFLOW_PROVIDER_TIMEOUT_SECONDS * 1_000,
    );
  });
  try {
    return await Promise.race([operation, timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** The action and business identities each work kind reports. */
function dispatchCorrelation(
  work: WorkshopWorkflowDispatchWork,
): Readonly<{ actionId: string; workItemId: string }> {
  switch (work.kind) {
    case 'validation':
      return { actionId: work.dispatchId, workItemId: work.validationRunId };
    case 'publication':
      return { actionId: work.attemptId, workItemId: work.releasePublicationId };
    case 'script_review':
      return { actionId: work.attemptId, workItemId: work.submissionId };
  }
}

function reportDispatchFailure(
  error: unknown,
  claim: WorkshopWorkflowDispatchClaim,
  failure: WorkshopWorkflowDispatchFailure,
  phase: 'provider_start' | 'decode_provider_result',
): void {
  reportWorkshopFailure(error, {
    level: failure.retryable ? 'warning' : 'error',
    boundary: 'workflow',
    subsystem: claim.work.kind,
    operation: 'dispatch_workflow',
    ...dispatchCorrelation(claim.work),
    attempt: claim.dispatchAttemptCount,
    retryable: failure.retryable,
    // A start that threw, timed out or answered unreadably may still have
    // created the instance; redispatch resolves the same instance ID.
    outcome: 'unknown',
    errorProjection: { kind: 'WorkflowDispatchError', ...failure, phase },
  });
}

export function createWorkshopWorkflowDispatchService<Transaction>(
  options: CreateWorkshopWorkflowDispatchServiceOptions<Transaction>,
): WorkshopWorkflowDispatchService {
  const now = options.now ?? (() => new Date());

  async function claimTarget(
    target: WorkshopWorkflowDispatchTarget,
  ): Promise<WorkshopWorkflowDispatchClaim | null> {
    return options.runTransaction((transaction) => {
      switch (target.kind) {
        case 'validation':
          return options.persistence.claimValidation(transaction, target.validationRunId);
        case 'publication':
          return options.persistence.claimPublication(transaction, target.releasePublicationId);
        case 'script_review':
          return options.persistence.claimScriptReview(transaction, target.attemptId);
      }
    });
  }

  async function settleFailure(
    claim: WorkshopWorkflowDispatchClaim,
    failure: WorkshopWorkflowDispatchFailure,
  ): Promise<void> {
    await options.runTransaction((transaction) => {
      switch (claim.work.kind) {
        case 'validation':
          return options.persistence.failValidation(transaction, claim, failure);
        case 'publication':
          return options.persistence.failPublication(transaction, claim, failure);
        case 'script_review':
          return options.persistence.failScriptReview(transaction, claim, failure);
      }
    });
  }

  return Object.freeze({
    async dispatch(target: WorkshopWorkflowDispatchTarget) {
      const claim = await claimTarget(target);
      if (claim === null) {
        return Object.freeze({ claimed: false, acknowledged: false });
      }

      if (
        claim.work.kind === 'validation'
        && claim.deadlineAt !== null
        && claim.deadlineAt.getTime() <= now().getTime()
      ) {
        await settleFailure(claim, transientProviderFailure());
        return Object.freeze({ claimed: true, acknowledged: false });
      }

      if (
        claim.work.kind === 'publication'
        && options.environment === 'development'
      ) {
        await settleFailure(
          claim,
          developmentPublicationUnsupportedFailure(),
        );
        return Object.freeze({ claimed: true, acknowledged: false });
      }

      let providerResult: unknown;
      try {
        providerResult = await withTimeout(options.provider.start(claim.work));
      } catch (error) {
        const failure = transientProviderFailure();
        reportDispatchFailure(error, claim, failure, 'provider_start');
        await settleFailure(claim, failure);
        return Object.freeze({ claimed: true, acknowledged: false });
      }

      let started;
      try {
        started = workshopWorkflowDispatchProviderResultSchema.parse(providerResult);
      } catch (error) {
        const failure = providerContractFailure();
        reportDispatchFailure(error, claim, failure, 'decode_provider_result');
        await settleFailure(claim, failure);
        return Object.freeze({ claimed: true, acknowledged: false });
      }

      const acknowledgement = await options.runTransaction((transaction) => {
        switch (claim.work.kind) {
          case 'validation':
            return options.persistence.acknowledgeValidation(transaction, claim, started.workflowRunId);
          case 'publication':
            return options.persistence.acknowledgePublication(transaction, claim, started.workflowRunId);
          case 'script_review':
            return options.persistence.acknowledgeScriptReview(transaction, claim, started.workflowRunId);
        }
      });
      // A Workflow may win its first-step fence before this acknowledgement,
      // or a competing provider run may lose that fence. Neither case rewrites
      // a real provider start as an application failure.
      return Object.freeze({
        claimed: true,
        acknowledged: acknowledgement.status === 'acknowledged',
      });
    },
  });
}
