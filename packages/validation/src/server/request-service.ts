import 'server-only';

import {
  submitDraftOutcomeSchemaV1,
  WorkshopValidationError,
  type SubmitDraftCommandV1,
  type SubmitDraftOutcomeV1,
  type SubmittedVersionV1,
  type ValidateDraftCommandV1,
  type ValidationRunReadModelV1,
} from '@daoyuan/validation/domain';
import {
  runCommittedWorkshopMutation,
  type WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import { withFailurePhase } from '@daoyuan/monitoring/effect';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import * as Effect from 'effect/Effect';
import { awaitPort, portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import type { WorkshopValidationRequestOperations } from './service';

export type WorkshopValidationRequestService = Readonly<{
  validateDraft: (
    request: Request,
    command: ValidateDraftCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<ValidationRunReadModelV1>;
  submitDraft: (
    request: Request,
    command: SubmitDraftCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<SubmitDraftOutcomeV1>;
}>;

export function createWorkshopValidationRequestService<Transaction>(
  requestIdentity: WorkshopRequestIdentity<Transaction>,
  validation: WorkshopValidationRequestOperations<Transaction>,
  startValidationRun: (validationRunId: string) => Promise<void>,
  /** Publishes a committed cleanup outbox row without waiting for reconciliation. */
  deferCleanupOutbox: (
    outboxId: string,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => void,
  /**
   * Hands every committed or replayed submission to App-configured follow-up
   * work, such as Script Review admission. It never throws.
   */
  afterSubmitted: (
    submission: SubmittedVersionV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => void,
): WorkshopValidationRequestService {
  const prepareAndStart = Effect.fn('validation.prepare-and-start')(function* (
    request: Request,
    command: ValidateDraftCommandV1,
    environment: Readonly<Record<string, string | undefined>> | undefined,
    operation: 'validate_draft' | 'submit_draft',
  ): Effect.fn.Return<ValidationRunReadModelV1, unknown> {
    const prepared = yield* awaitPort(runCommittedWorkshopMutation(
      requestIdentity,
      request,
      (actor, transaction) => validation.prepareValidationRun(actor, transaction, command),
      environment,
    ));
    if (prepared.run.status === 'queued') {
      // The database transaction commits before Workflow can start the run.
      // Reconciliation handles a committed run if the fast start path fails.
      yield* portStep(() => startValidationRun(prepared.validationRunId)).pipe(
        withFailurePhase('workflow_start'),
        Effect.catch((error) => Effect.sync(() => reportWorkshopFailure(error, {
          boundary: 'http',
          subsystem: 'validation',
          operation,
          level: 'warning',
          workItemId: prepared.validationRunId,
          // The queued run is committed and answered; only the fast-path
          // Workflow start is left to reconciliation.
          outcome: 'committed',
        }, request))),
      );
    }
    return prepared.run;
  });

  const submitOnce = Effect.fn('validation.submit-once')(function* (
    request: Request,
    command: SubmitDraftCommandV1,
    environment: Readonly<Record<string, string | undefined>> | undefined,
  ): Effect.fn.Return<SubmitDraftOutcomeV1, unknown> {
    const mutation = yield* awaitPort(runCommittedWorkshopMutation(
      requestIdentity,
      request,
      (actor, transaction) => validation.promoteValidatedSubmission(actor, transaction, command),
      environment,
    ));
    for (const outboxId of mutation.cleanupOutboxIds) {
      deferCleanupOutbox(outboxId, environment ?? process.env);
    }
    if (mutation.outcome.outcome === 'submitted') {
      afterSubmitted(mutation.outcome.submission, environment ?? process.env);
    }
    return mutation.outcome;
  });

  return Object.freeze({
    validateDraft: promiseFunction((
      request: Request,
      command: ValidateDraftCommandV1,
      environment?: Readonly<Record<string, string | undefined>>,
    ) => prepareAndStart(request, command, environment, 'validate_draft')),

    submitDraft: promiseFunction(Effect.fn('validation.submit-draft')(function* (
      request: Request,
      command: SubmitDraftCommandV1,
      environment?: Readonly<Record<string, string | undefined>>,
    ): Effect.fn.Return<SubmitDraftOutcomeV1, unknown> {
      // Exact awaiting_review replays return here without trying to validate a frozen Draft.
      const replayed = yield* submitOnce(request, command, environment).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catchIf(
          (error) => error instanceof WorkshopValidationError
            && (error.code === 'VALIDATION_RUN_STALE' || error.code === 'VALIDATION_BLOCKED'),
          () => Effect.succeed(null),
        ),
      );
      if (replayed !== null) return replayed;

      const run = yield* prepareAndStart(request, command, environment, 'submit_draft');
      if (run.isStale) {
        return yield* Effect.fail(new WorkshopValidationError(
          'VALIDATION_RUN_STALE',
          'The Workshop validation run is no longer current',
        ));
      }
      const outcome = runFailurePhaseSync('response_projection', () => {
        if (run.status === 'failed') {
          return submitDraftOutcomeSchemaV1.parse({
            outcome: 'validation_failed',
            report: run.report,
          });
        }
        if (run.status === 'queued' || run.status === 'running') {
          return submitDraftOutcomeSchemaV1.parse({
            outcome: 'validation_pending',
            run,
          });
        }
        if (run.report.summary.gate === 'blocked') {
          return submitDraftOutcomeSchemaV1.parse({
            outcome: 'validation_blocked',
            report: run.report,
          });
        }
        return null;
      });
      return outcome ?? (yield* submitOnce(request, command, environment));
    })),
  });
}
