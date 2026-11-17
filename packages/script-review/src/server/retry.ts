import 'server-only';

import {
  requireWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import {
  runCommittedWorkshopMutation,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  SCRIPT_REVIEW_AGENT_BYPASS_THRESHOLD,
  SCRIPT_REVIEW_CONFIGURATION_ID,
  type ScriptReviewToolStage,
} from '@daoyuan/script-review/domain/attempt';
import {
  scriptReviewRetryResponseSchemaV1,
  type ScriptReviewHttpErrorCode,
  type ScriptReviewRetryCommandDataV1,
  type ScriptReviewRetryResponseDataV1,
} from '@daoyuan/script-review/domain/transport';

import type {
  AdmitScriptReviewAttemptResult,
  ScriptReviewAttemptPersistence,
  ScriptReviewPersistenceFailureCode,
  ScriptReviewPersistenceResult,
} from './persistence';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

/** A decoded retry command for the submission its route names. */
export type ScriptReviewRetryInput = Readonly<Omit<ScriptReviewRetryCommandDataV1, 'bypassedStages'> & {
  submissionId: string;
  bypassedStages: readonly ScriptReviewToolStage[];
}>;

type RetryPersistence<Transaction> = Pick<ScriptReviewAttemptPersistence<Transaction>, 'readAttempt' | 'admitRetryAttempt'>;

/** A retry the request cannot perform, by its Script Review HTTP error code. */
export class ScriptReviewRequestError extends Error {
  constructor(readonly code: ScriptReviewHttpErrorCode, options?: ErrorOptions) {
    super(`Script Review request failed: ${code}`, options);
    this.name = 'ScriptReviewRequestError';
  }
}

const REQUEST_ERROR_CODES = Object.freeze({
  not_found: 'SCRIPT_REVIEW_NOT_FOUND',
  state_conflict: 'SCRIPT_REVIEW_RETRY_CONFLICT',
  snapshot_mismatch: 'SCRIPT_REVIEW_DATA_INTEGRITY_FAILED',
  data_integrity: 'SCRIPT_REVIEW_DATA_INTEGRITY_FAILED',
} as const satisfies Record<ScriptReviewPersistenceFailureCode, ScriptReviewHttpErrorCode>);

function requestValue<Value>(result: ScriptReviewPersistenceResult<Value>): Value {
  if (result.ok) return result.value;
  throw new ScriptReviewRequestError(REQUEST_ERROR_CODES[result.code], { cause: result.cause });
}

/**
 * Admits an administrator's retry of the attempt they saw fail inside the
 * caller's transaction, against the snapshot that attempt analysed. The
 * client request ID is the new attempt's ID, so replays are exact.
 */
export async function registerScriptReviewRetry<Transaction>(
  deps: Readonly<{ persistence: RetryPersistence<Transaction> }>,
  actor: WorkshopActor,
  transaction: Transaction,
  input: ScriptReviewRetryInput,
): Promise<AdmitScriptReviewAttemptResult> {
  requireWorkshopCapability(actor, 'manage_script_review');
  const after = requestValue(await deps.persistence.readAttempt(transaction, input.afterAttemptId));
  if (after.submissionId !== input.submissionId) throw new ScriptReviewRequestError('SCRIPT_REVIEW_NOT_FOUND');
  return requestValue(await deps.persistence.admitRetryAttempt(transaction, {
    attemptId: input.clientRequestId,
    submissionId: input.submissionId,
    expectedSnapshotHash: after.snapshotHash,
    reviewConfigurationId: SCRIPT_REVIEW_CONFIGURATION_ID,
    agentBypassThreshold: SCRIPT_REVIEW_AGENT_BYPASS_THRESHOLD,
    afterAttemptId: input.afterAttemptId,
    initiatedByProfileId: actor.profileId,
    bypassedToolStages: input.bypassedStages,
  }));
}

/**
 * Commits a retry, then starts its analysis while the attempt is still
 * pending. Once the retry committed, a failed start or response leaves the
 * outcome unknown to the client, whose replay with the same client request ID
 * retries startup.
 */
export function createScriptReviewRetry<Transaction>(options: Readonly<{
  persistence: RetryPersistence<Transaction>;
  start: (attemptId: string, environment?: WorkshopEnvironment) => Promise<void>;
}>): (
  identity: Pick<WorkshopRequestIdentity<Transaction>, 'withMutationActor'>,
  request: Request,
  input: ScriptReviewRetryInput,
  environment?: WorkshopEnvironment,
) => Promise<ScriptReviewRetryResponseDataV1> {
  return async (identity, request, input, environment) => {
    const { changed, attempt } = await runCommittedWorkshopMutation(
      identity,
      request,
      (actor, transaction) => registerScriptReviewRetry(options, actor, transaction, input),
      environment,
    );
    try {
      if (attempt.status === 'pending') await options.start(attempt.attemptId, environment);
      return scriptReviewRetryResponseSchemaV1.shape.data.parse({
        attemptId: attempt.attemptId,
        changed,
        bypassedStages: attempt.bypassedToolStages,
      });
    } catch (error) {
      throw new WorkshopMutationOutcomeUnknownError(error);
    }
  };
}
