import 'server-only';

import {
  submitDraftOutcomeSchemaV1,
  WorkshopValidationError,
  type GetValidationRunCommandV1,
  type SubmitDraftCommandV1,
  type SubmitDraftOutcomeV1,
  type ValidateDraftCommandV1,
  type ValidationRunReadModelV1,
} from '@/modules/validation/domain';
import {
  commitWorkshopProfileMutation,
} from '@/modules/identity/server/profile-persistence';
import type {
  WorkshopRequestIdentity,
} from '@/modules/identity/server/request-actor';

import type { WorkshopValidationService } from './service';

export type WorkshopValidationRequestService = Readonly<{
  validateDraft: (
    request: Request,
    command: ValidateDraftCommandV1,
    environment?: Readonly<Record<string, string | undefined>>,
  ) => Promise<ValidationRunReadModelV1>;
  getValidationRun: (
    request: Request,
    command: GetValidationRunCommandV1,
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
): WorkshopValidationRequestService {
  async function prepareAndEnqueue(
    request: Request,
    command: ValidateDraftCommandV1,
    environment: Readonly<Record<string, string | undefined>> | undefined,
  ): Promise<ValidationRunReadModelV1> {
    const prepared = await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await validation.prepareValidationRun(actor, transaction, command),
      ),
      environment,
    );
    if (prepared.result.created && prepared.result.run.status === 'queued') {
      // The database transaction commits before Workflow can claim the run.
      try {
        await dispatcher.enqueueValidationRun(prepared.result.validationRunId);
      } catch {
        // The queued row is the durable work item. A provider outage cannot
        // roll back this committed command; an authorized reviewer must
        // explicitly reset and restart it.
      }
    }
    return prepared.result.run;
  }

  async function submitOnce(
    request: Request,
    command: SubmitDraftCommandV1,
    environment: Readonly<Record<string, string | undefined>> | undefined,
  ): Promise<SubmitDraftOutcomeV1> {
    const outcome = await requestIdentity.withMutationActor(
      request,
      async (actor, transaction) => commitWorkshopProfileMutation(
        await validation.promoteValidatedSubmission(actor, transaction, command),
      ),
      environment,
    );
    return outcome.result;
  }

  return Object.freeze({
    validateDraft: prepareAndEnqueue,

    async getValidationRun(request, command, environment) {
      const outcome = await requestIdentity.withExistingActor(
        request,
        (actor, transaction) => validation.readValidationRun(
          actor,
          transaction,
          command.data.validationRunId,
        ),
        environment,
      );
      if (!outcome) {
        throw new WorkshopValidationError(
          'VALIDATION_RUN_NOT_FOUND',
          'The requested Workshop validation run does not exist',
        );
      }
      return outcome.result;
    },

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

      const run = await prepareAndEnqueue(request, command, environment);
      if (run.isStale) {
        throw new WorkshopValidationError(
          'VALIDATION_RUN_STALE',
          'The Workshop validation run is no longer current',
        );
      }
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
      return submitOnce(request, command, environment);
    },
  });
}
