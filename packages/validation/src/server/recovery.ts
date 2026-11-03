import 'server-only';

import { and, asc, eq, isNotNull, isNull, lte, or, sql } from 'drizzle-orm';

import {
  workshopValidationRuns,
  WORKSHOP_VALIDATION_MAX_RECOVERY_RESTARTS,
  WORKSHOP_VALIDATION_RECOVERY_BATCH_SIZE,
  WORKSHOP_VALIDATION_RECOVERY_COOLDOWN_SECONDS,
} from '@daoyuan/database/workshop/schema';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import type { WorkshopValidationBindings } from './drizzle-service-dependencies';
import { createWorkshopValidationExecutionService } from './execution-runtime';
import type {
  ValidationWorkflowRecoveryCandidate,
  ValidationWorkflowRecoveryClaim,
} from './persistence';
import type {
  WorkshopValidationExecutionAttemptResult,
  WorkshopValidationService,
} from './service';

const cooldownInterval = sql.raw(
  `interval '${WORKSHOP_VALIDATION_RECOVERY_COOLDOWN_SECONDS} seconds'`,
);
const now = sql`statement_timestamp()`;
const cooldownElapsed = or(
  isNull(workshopValidationRuns.recoveryObservedAt),
  lte(workshopValidationRuns.recoveryObservedAt, sql`${now} - ${cooldownInterval}`),
);
const expiredRun = and(
  eq(workshopValidationRuns.status, 'running'),
  isNotNull(workshopValidationRuns.workflowRunId),
  isNotNull(workshopValidationRuns.claimToken),
  lte(workshopValidationRuns.deadlineAt, now),
  lte(workshopValidationRuns.claimExpiresAt, now),
  cooldownElapsed,
);

function matchesCandidate(candidate: ValidationWorkflowRecoveryCandidate) {
  return and(
    expiredRun,
    eq(workshopValidationRuns.validationRunId, candidate.validationRunId),
    eq(workshopValidationRuns.workflowRunId, candidate.workflowRunId),
    eq(workshopValidationRuns.claimToken, candidate.claimToken),
    eq(workshopValidationRuns.claimGeneration, candidate.claimGeneration),
    eq(
      workshopValidationRuns.recoveryAttemptCount,
      candidate.recoveryAttemptCount,
    ),
    candidate.recoveryObservedAt === null
      ? isNull(workshopValidationRuns.recoveryObservedAt)
      : eq(workshopValidationRuns.recoveryObservedAt, candidate.recoveryObservedAt),
  );
}

type ValidationWorkflowRecoveryDecision =
  | Readonly<{ kind: 'lost' }>
  | (ValidationWorkflowRecoveryClaim & Readonly<{ kind: 'restart' }>)
  | (ValidationWorkflowRecoveryClaim & Readonly<{ kind: 'settle_exhausted' }>);

type ValidationWorkflowExhaustedRecoveryClaim = Extract<
  ValidationWorkflowRecoveryDecision,
  Readonly<{ kind: 'settle_exhausted' }>
>;

type WorkshopValidationRecoveryService = Readonly<{
  listExpiredValidationWorkflowRuns(
    limit?: number,
  ): Promise<readonly ValidationWorkflowRecoveryCandidate[]>;
  claimExpiredValidationWorkflowRun(
    candidate: ValidationWorkflowRecoveryCandidate,
  ): Promise<ValidationWorkflowRecoveryDecision>;
  observeExpiredValidationWorkflowRun(
    candidate: ValidationWorkflowRecoveryCandidate,
  ): Promise<'observed' | 'lost'>;
  settleExhaustedValidationWorkflowRun(
    claim: ValidationWorkflowExhaustedRecoveryClaim,
  ): Promise<WorkshopValidationExecutionAttemptResult | Readonly<{ kind: 'lost' }>>;
}>;

type CreateWorkshopValidationRecoveryServiceOptions = Readonly<{
  bindings: WorkshopValidationBindings;
  environment?: Readonly<Record<string, string | undefined>>;
  settleExhaustedRecoveryClaim?: WorkshopValidationService<
    WorkshopDatabaseTransaction
  >['settleExhaustedRecoveryClaim'];
}>;

export function createWorkshopValidationRecoveryService(
  options: CreateWorkshopValidationRecoveryServiceOptions,
): WorkshopValidationRecoveryService {
  const execute = options.bindings.runDatabaseOperation;
  const environment = options.environment ?? process.env;
  const runTransaction = <Result>(
    operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
  ) => execute((database) => database.transaction(operation), environment);
  let settleExhaustedRecoveryClaim = options.settleExhaustedRecoveryClaim;

  return Object.freeze({
    async listExpiredValidationWorkflowRuns(limit = WORKSHOP_VALIDATION_RECOVERY_BATCH_SIZE) {
      if (!Number.isSafeInteger(limit) || limit < 0) {
        throw new RangeError('Validation recovery limit must be a nonnegative integer');
      }
      if (limit === 0) return Object.freeze([]);
      const rows = await runTransaction((transaction) => transaction.select({
        validationRunId: workshopValidationRuns.validationRunId,
        workflowRunId: workshopValidationRuns.workflowRunId,
        claimToken: workshopValidationRuns.claimToken,
        claimGeneration: workshopValidationRuns.claimGeneration,
        claimExpiresAt: workshopValidationRuns.claimExpiresAt,
        deadlineAt: workshopValidationRuns.deadlineAt,
        recoveryAttemptCount: workshopValidationRuns.recoveryAttemptCount,
        recoveryObservedAt: workshopValidationRuns.recoveryObservedAt,
      }).from(workshopValidationRuns).where(expiredRun).orderBy(
        asc(sql`${workshopValidationRuns.recoveryObservedAt} is not null`),
        asc(workshopValidationRuns.recoveryObservedAt),
        asc(workshopValidationRuns.deadlineAt),
        asc(workshopValidationRuns.validationRunId),
      ).limit(Math.min(limit, WORKSHOP_VALIDATION_RECOVERY_BATCH_SIZE)));
      return Object.freeze(rows.flatMap((row) => (
        row.workflowRunId === null
        || row.claimToken === null
        || row.claimExpiresAt === null
          ? []
          : [Object.freeze({
              ...row,
              workflowRunId: row.workflowRunId,
              claimToken: row.claimToken,
              claimExpiresAt: row.claimExpiresAt,
            })]
      )));
    },

    async claimExpiredValidationWorkflowRun(candidate) {
      const [claimed] = await runTransaction((transaction) => transaction.update(
        workshopValidationRuns,
      ).set({
        recoveryAttemptCount: sql`case
          when ${workshopValidationRuns.recoveryAttemptCount}
            < ${WORKSHOP_VALIDATION_MAX_RECOVERY_RESTARTS}
          then ${workshopValidationRuns.recoveryAttemptCount} + 1
          else ${workshopValidationRuns.recoveryAttemptCount}
        end`,
        recoveryObservedAt: sql`date_trunc('milliseconds', ${now})`,
        updatedAt: now,
      }).where(matchesCandidate(candidate)).returning({
        recoveryAttemptCount: workshopValidationRuns.recoveryAttemptCount,
        recoveryObservedAt: workshopValidationRuns.recoveryObservedAt,
      }));
      if (!claimed) return Object.freeze({ kind: 'lost' as const });
      if (claimed.recoveryObservedAt === null) {
        throw new Error('Validation recovery claim did not persist its timestamp');
      }
      return Object.freeze({
        ...candidate,
        kind: candidate.recoveryAttemptCount < WORKSHOP_VALIDATION_MAX_RECOVERY_RESTARTS
          ? 'restart' as const
          : 'settle_exhausted' as const,
        recoveryAttemptCount: claimed.recoveryAttemptCount,
        recoveryObservedAt: claimed.recoveryObservedAt,
      });
    },

    async observeExpiredValidationWorkflowRun(candidate) {
      const [observed] = await runTransaction((transaction) => transaction.update(
        workshopValidationRuns,
      ).set({
        recoveryObservedAt: sql`date_trunc('milliseconds', ${now})`,
        updatedAt: now,
      }).where(matchesCandidate(candidate)).returning({
        validationRunId: workshopValidationRuns.validationRunId,
      }));
      return observed ? 'observed' as const : 'lost' as const;
    },

    settleExhaustedValidationWorkflowRun(claim) {
      settleExhaustedRecoveryClaim ??= createWorkshopValidationExecutionService(
        environment,
        {
          ...options.bindings,
          // Settling an exhausted claim records a failure; it runs no rules.
          entryContentStore: {
            access: 'private',
            get: () => Promise.reject(new Error('Validation recovery does not read entry content')),
          },
        },
      ).settleExhaustedRecoveryClaim;
      return settleExhaustedRecoveryClaim(claim);
    },
  });
}
