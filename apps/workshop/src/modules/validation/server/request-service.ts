import 'server-only';

import {
  submitDraftOutcomeSchemaV1,
  WorkshopValidationError,
  type SubmitDraftCommandV1,
  type SubmitDraftOutcomeV1,
  type ValidateDraftCommandV1,
  type ValidationRunReadModelV1,
} from '@/modules/validation/domain';
import {
  commitWorkshopProfileMutation,
} from '@/modules/identity/server/profile-persistence';
import { deferWorkshopCleanupOutbox } from '@/modules/cleanup/server/publisher';
import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';
import {
  runWorkshopFailurePhase,
  runWorkshopFailurePhaseSync,
} from '@/platform/observability/server/failure-phase';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

import type { WorkshopValidationService } from './service';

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

export type WorkshopValidationExecutionDispatcher = Readonly<{
  enqueueValidationRun(
    validationRunId: string,
  ): Promise<Readonly<{ workflowRunId?: string }>>;
}>;

export function createWorkshopValidationRequestService<Transaction>(
  requestIdentity: WorkshopRequestIdentity<Transaction>,
  validation: WorkshopValidationService<Transaction>,
  dispatcher: WorkshopValidationExecutionDispatcher,
  deferCleanupOutbox: (
    outboxId: string,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => void = deferWorkshopCleanupOutbox,
): WorkshopValidationRequestService {
  async function prepareAndEnqueue(
    request: Request,
    command: ValidateDraftCommandV1,
    environment: Readonly<Record<string, string | undefined>> | undefined,
    operation: 'validate_draft' | 'submit_draft',
  ): Promise<ValidationRunReadModelV1> {
    const prepared = await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await validation.prepareValidationRun(actor, transaction, command),
      ),
      environment,
    );
    if (prepared.result.run.status === 'queued') {
      // The database transaction commits before Workflow can claim the run.
      try {
        await runWorkshopFailurePhase('workflow_dispatch', () => (
          dispatcher.enqueueValidationRun(prepared.result.validationRunId)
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
        }, request);
      }
    }
    return prepared.result.run;
  }

  async function submitOnce(
    request: Request,
    command: SubmitDraftCommandV1,
    environment: Readonly<Record<string, string | undefined>> | undefined,
  ): Promise<SubmitDraftOutcomeV1> {
    const mutation = await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await validation.promoteValidatedSubmission(actor, transaction, command),
      ),
      environment,
    );
    for (const outboxId of mutation.result.cleanupOutboxIds) {
      try {
        runWorkshopFailurePhaseSync('submission_cleanup', () => (
          deferCleanupOutbox(outboxId, environment ?? process.env)
        ));
      } catch (error) {
        // The committed submission remains successful when fast Queue publication is unavailable.
        reportWorkshopFailure(error, {
          boundary: 'http',
          subsystem: 'validation',
          operation: 'submit_draft',
          level: 'warning',
        }, request);
      }
    }
    return mutation.result.outcome;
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
      const outcome = runWorkshopFailurePhaseSync('response_projection', () => {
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
