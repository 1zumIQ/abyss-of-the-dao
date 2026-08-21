import 'server-only';

import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import { withWorkshopDb } from '@/platform/database/server';
import {
  WORKSHOP_WORKFLOW_PROVIDER_TIMEOUT_SECONDS,
} from '@/platform/maintenance';

import {
  workshopWorkflowDispatchFailureDataSchemaV1,
  type WorkshopWorkflowDispatchFailure,
  type WorkshopWorkflowDispatchProvider,
} from './contract';
import {
  createDrizzleWorkshopWorkflowDispatchPersistence,
  type WorkshopWorkflowDispatchClaim,
  type WorkshopWorkflowDispatchPersistence,
} from './persistence';

export type WorkshopWorkflowDispatchTarget =
  | Readonly<{ kind: 'validation'; validationRunId: string }>
  | Readonly<{ kind: 'publication'; releasePublicationId: string }>;

export interface WorkshopWorkflowDispatchService {
  /**
   * Dispatches exactly one explicitly addressed business target. This service
   * never scans, retries, or reconciles durable work on its own.
   */
  dispatch(target: WorkshopWorkflowDispatchTarget): Promise<Readonly<{
    claimed: boolean;
    acknowledged: boolean;
  }>>;
}

export type WorkshopWorkflowDispatchTransactionRunner<Transaction> = <Result>(
  operation: (transaction: Transaction) => Promise<Result>,
) => Promise<Result>;

export type CreateWorkshopWorkflowDispatchServiceOptions<Transaction> = Readonly<{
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

export function createWorkshopWorkflowDispatchService<Transaction>(
  options: CreateWorkshopWorkflowDispatchServiceOptions<Transaction>,
): WorkshopWorkflowDispatchService {
  const now = options.now ?? (() => new Date());

  async function claimTarget(
    target: WorkshopWorkflowDispatchTarget,
  ): Promise<WorkshopWorkflowDispatchClaim | null> {
    return options.runTransaction((transaction) => (
      target.kind === 'validation'
        ? options.persistence.claimValidation(
            transaction,
            target.validationRunId,
          )
        : options.persistence.claimPublication(
            transaction,
            target.releasePublicationId,
          )
    ));
  }

  async function settleTerminalFailure(
    claim: WorkshopWorkflowDispatchClaim,
    failure: WorkshopWorkflowDispatchFailure,
  ): Promise<void> {
    await options.runTransaction((transaction) => (
      claim.work.kind === 'validation'
        ? options.persistence.recordFailure(transaction, claim, failure)
        : options.persistence.failPublication(transaction, claim, failure)
    ));
  }

  async function recordStartFailure(
    claim: WorkshopWorkflowDispatchClaim,
    failure: WorkshopWorkflowDispatchFailure,
  ): Promise<void> {
    await options.runTransaction(
      (transaction) => options.persistence.recordFailure(
        transaction,
        claim,
        failure,
      ),
    );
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
        await recordStartFailure(claim, transientProviderFailure());
        return Object.freeze({ claimed: true, acknowledged: false });
      }

      if (
        claim.work.kind === 'publication'
        && options.environment === 'development'
      ) {
        await settleTerminalFailure(
          claim,
          developmentPublicationUnsupportedFailure(),
        );
        return Object.freeze({ claimed: true, acknowledged: false });
      }

      let started: Readonly<{ workflowRunId: string }>;
      try {
        started = await withTimeout(options.provider.start(claim.work));
      } catch {
        await recordStartFailure(claim, transientProviderFailure());
        return Object.freeze({ claimed: true, acknowledged: false });
      }

      if (!hasCanonicalWorkflowRunId(started.workflowRunId)) {
        await settleTerminalFailure(claim, providerContractFailure());
        return Object.freeze({ claimed: true, acknowledged: false });
      }

      const acknowledgement = await options.runTransaction(
        (transaction) => options.persistence.acknowledge(
          transaction,
          claim,
          started.workflowRunId,
        ),
      );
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
    environment: environment.DAOYUAN_ENVIRONMENT,
    persistence: createDrizzleWorkshopWorkflowDispatchPersistence(),
    provider,
    runTransaction,
  });
}
