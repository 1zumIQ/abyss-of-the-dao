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
import { runFailurePhase, runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';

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

type WorkshopValidationExecutionDispatcher = Readonly<{
  enqueueValidationRun(validationRunId: string): Promise<void>;
}>;

export function createWorkshopValidationRequestService<Transaction>(
  requestIdentity: WorkshopRequestIdentity<Transaction>,
  validation: WorkshopValidationRequestOperations<Transaction>,
  dispatcher: WorkshopValidationExecutionDispatcher,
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
  async function prepareAndEnqueue(
    request: Request,
    command: ValidateDraftCommandV1,
    environment: Readonly<Record<string, string | undefined>> | undefined,
    operation: 'validate_draft' | 'submit_draft',
  ): Promise<ValidationRunReadModelV1> {
    const prepared = await runCommittedWorkshopMutation(
      requestIdentity,
      request,
      (actor, transaction) => validation.prepareValidationRun(actor, transaction, command),
      environment,
    );
    if (prepared.run.status === 'queued') {
      // The database transaction commits before Workflow can claim the run.
      try {
        await runFailurePhase('workflow_dispatch', () => (
          dispatcher.enqueueValidationRun(prepared.validationRunId)
        ));
      } catch (error) {
        // Dispatch owns truthful terminalization of a claimed start failure.
        // The committed run remains readable even if that fast path itself is
        // temporarily unavailable to this request.
        reportWorkshopFailure(error, {
          boundary: 'http',
          subsystem: 'validation',
          operation,
          level: 'warning',
          workItemId: prepared.validationRunId,
          // The queued run is committed and answered; only the fast-path
          // Workflow start is left to recovery.
          outcome: 'committed',
        }, request);
      }
    }
    return prepared.run;
  }

  async function submitOnce(
    request: Request,
    command: SubmitDraftCommandV1,
    environment: Readonly<Record<string, string | undefined>> | undefined,
  ): Promise<SubmitDraftOutcomeV1> {
    const mutation = await runCommittedWorkshopMutation(
      requestIdentity,
      request,
      (actor, transaction) => validation.promoteValidatedSubmission(actor, transaction, command),
      environment,
    );
    for (const outboxId of mutation.cleanupOutboxIds) {
      deferCleanupOutbox(outboxId, environment ?? process.env);
    }
    if (mutation.outcome.outcome === 'submitted') {
      afterSubmitted(mutation.outcome.submission, environment ?? process.env);
    }
    return mutation.outcome;
  }

  return Object.freeze({
    validateDraft: (request, command, environment) => (
      prepareAndEnqueue(request, command, environment, 'validate_draft')
    ),

    async submitDraft(request, command, environment) {
      try {
        // Exact awaiting_review replays return here without trying to validate a frozen Draft.
        return await submitOnce(request, command, environment);
      } catch (error) {
        if (
          !(error instanceof WorkshopValidationError)
          || (
            error.code !== 'VALIDATION_RUN_STALE'
            && error.code !== 'VALIDATION_BLOCKED'
          )
        ) {
          throw error;
        }
      }

      const run = await prepareAndEnqueue(request, command, environment, 'submit_draft');
      if (run.isStale) {
        throw new WorkshopValidationError(
          'VALIDATION_RUN_STALE',
          'The Workshop validation run is no longer current',
        );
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
      return outcome ?? submitOnce(request, command, environment);
    },
  });
}
