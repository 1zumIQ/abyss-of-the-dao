import 'server-only';

import {
  publicationWorkflowInputCodec,
  publicationWorkflowInputDataSchemaV1,
  publicationWorkflowStartResultSchemaV1,
  type PublicationWorkflowInputEnvelopeV1,
  type WorkshopPublicationWorkflowDispatchService,
} from '@/modules/publication/domain';

export type PublicationWorkflowStarter = (
  input: PublicationWorkflowInputEnvelopeV1,
) => Promise<unknown>;

export type WorkshopPublicationWorkflowDispatcher = Readonly<{
  dispatchRegisteredAttempt: (releasePublicationId: string) => Promise<void>;
}>;

export class WorkshopPublicationWorkflowDispatchError extends Error {
  readonly code = 'WORKSHOP_PUBLICATION_WORKFLOW_DISPATCH_FAILED';

  constructor() {
    super('The publication Workflow could not be started safely');
    this.name = 'WorkshopPublicationWorkflowDispatchError';
  }
}

/**
 * Coordinates an already committed attempt with a Workflow launcher. Attempt
 * registration remains a database concern and every launcher invocation is a
 * fresh run; durable idempotency is enforced by the first fenced step.
 */
export function createWorkshopPublicationWorkflowDispatcher(
  service: WorkshopPublicationWorkflowDispatchService,
  startWorkflow: PublicationWorkflowStarter,
): WorkshopPublicationWorkflowDispatcher {
  return Object.freeze({
    async dispatchRegisteredAttempt(releasePublicationId) {
      let prepared;
      try {
        prepared = await service.prepareWorkflowDispatch(releasePublicationId);
      } catch {
        throw new WorkshopPublicationWorkflowDispatchError();
      }
      if (prepared.status === 'terminal') return;

      const input = publicationWorkflowInputDataSchemaV1.safeParse(prepared.input);
      if (
        !input.success
        || input.data.releasePublicationId !== releasePublicationId
      ) {
        try {
          await service.recordWorkflowStartFailure({
            releasePublicationId,
            attemptId: prepared.input.attemptId,
            error: new Error('Prepared publication Workflow input is inconsistent'),
          });
        } catch {
          // The caller receives one safe error regardless of persistence details.
        }
        throw new WorkshopPublicationWorkflowDispatchError();
      }

      let started: unknown;
      try {
        started = await startWorkflow(publicationWorkflowInputCodec.encode(input.data));
      } catch (error) {
        try {
          await service.recordWorkflowStartFailure({
            releasePublicationId: input.data.releasePublicationId,
            attemptId: input.data.attemptId,
            error,
          });
        } catch {
          // A provider or persistence error must not escape the dispatch boundary.
        }
        throw new WorkshopPublicationWorkflowDispatchError();
      }

      const startResult = publicationWorkflowStartResultSchemaV1.safeParse(started);
      if (!startResult.success) {
        throw new WorkshopPublicationWorkflowDispatchError();
      }
      try {
        await service.recordWorkflowStarted({
          releasePublicationId: input.data.releasePublicationId,
          attemptId: input.data.attemptId,
          workflowRunId: startResult.data.runId,
        });
      } catch {
        // The real run may still register itself in its first fenced step. A
        // successful start must never be reclassified as a failed attempt.
        throw new WorkshopPublicationWorkflowDispatchError();
      }
    },
  });
}
