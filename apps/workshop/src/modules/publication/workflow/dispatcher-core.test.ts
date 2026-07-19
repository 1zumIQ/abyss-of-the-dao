import { describe, expect, it, jest } from '@jest/globals';

import type { WorkshopPublicationWorkflowDispatchService } from '@/modules/publication/domain';

import {
  createWorkshopPublicationWorkflowDispatcher,
  WorkshopPublicationWorkflowDispatchError,
} from './dispatcher-core';

const releasePublicationId = '019b1022-8a8e-7a86-96e8-3d458ac37101';
const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37102';

function dispatchService(
  overrides: Partial<WorkshopPublicationWorkflowDispatchService> = {},
): WorkshopPublicationWorkflowDispatchService {
  return {
    prepareWorkflowDispatch: async () => ({
      status: 'ready',
      input: { releasePublicationId, attemptId },
    }),
    recordWorkflowStarted: async () => undefined,
    recordWorkflowStartFailure: async () => undefined,
    ...overrides,
  };
}

describe('publication Workflow dispatcher', () => {
  it('starts the exact registered attempt with a current envelope', async () => {
    const startWorkflow = jest.fn(async (_input: unknown) => ({ runId: 'run-1' }));
    const recordWorkflowStarted = jest.fn(async (
      _record: Parameters<
        WorkshopPublicationWorkflowDispatchService['recordWorkflowStarted']
      >[0],
    ) => undefined);
    const dispatcher = createWorkshopPublicationWorkflowDispatcher(
      dispatchService({ recordWorkflowStarted }),
      startWorkflow,
    );

    await expect(
      dispatcher.dispatchRegisteredAttempt(releasePublicationId),
    ).resolves.toBeUndefined();
    expect(startWorkflow).toHaveBeenCalledWith({
      schemaVersion: 1,
      data: { releasePublicationId, attemptId },
    });
    expect(recordWorkflowStarted).toHaveBeenCalledWith({
      releasePublicationId,
      attemptId,
      workflowRunId: 'run-1',
    });
  });

  it('accepts start registration after the same run has already claimed', async () => {
    let claimedRunId: string | null = null;
    const recordWorkflowStarted = jest.fn(async (
      record: Parameters<
        WorkshopPublicationWorkflowDispatchService['recordWorkflowStarted']
      >[0],
    ) => {
      expect(record.workflowRunId).toBe(claimedRunId);
    });
    const dispatcher = createWorkshopPublicationWorkflowDispatcher(
      dispatchService({ recordWorkflowStarted }),
      async (_input: unknown) => {
        // Workflow SDK may enqueue the run and execute its first step before
        // start() returns the handle to the dispatcher.
        claimedRunId = 'run-claimed-before-start-return';
        return { runId: claimedRunId };
      },
    );

    await expect(
      dispatcher.dispatchRegisteredAttempt(releasePublicationId),
    ).resolves.toBeUndefined();
    expect(recordWorkflowStarted).toHaveBeenCalledTimes(1);
  });

  it('does not create a new run for a terminal preparation', async () => {
    const startWorkflow = jest.fn(async (_input: unknown) => ({ runId: 'run-unused' }));
    const dispatcher = createWorkshopPublicationWorkflowDispatcher(
      dispatchService({
        prepareWorkflowDispatch: async () => ({ status: 'terminal' }),
      }),
      startWorkflow,
    );

    await dispatcher.dispatchRegisteredAttempt(releasePublicationId);
    expect(startWorkflow).not.toHaveBeenCalled();
  });

  it('records start failure without exposing provider details', async () => {
    const providerError = new Error('provider credential and internal URL');
    const recordWorkflowStartFailure = jest.fn(async (
      _record: Parameters<
        WorkshopPublicationWorkflowDispatchService['recordWorkflowStartFailure']
      >[0],
    ) => undefined);
    const dispatcher = createWorkshopPublicationWorkflowDispatcher(
      dispatchService({ recordWorkflowStartFailure }),
      async (_input: unknown) => Promise.reject(providerError),
    );

    const error = await dispatcher.dispatchRegisteredAttempt(
      releasePublicationId,
    ).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(WorkshopPublicationWorkflowDispatchError);
    expect(String(error)).not.toContain(providerError.message);
    expect(recordWorkflowStartFailure).toHaveBeenCalledWith({
      releasePublicationId,
      attemptId,
      error: providerError,
    });
  });

  it('cannot overwrite a run that claimed before its start response was lost', async () => {
    let attemptStatus: 'pending' | 'running' | 'failed' = 'pending';
    const recordWorkflowStartFailure = jest.fn(async () => {
      if (attemptStatus === 'pending') attemptStatus = 'failed';
    });
    const dispatcher = createWorkshopPublicationWorkflowDispatcher(
      dispatchService({ recordWorkflowStartFailure }),
      async (_input: unknown) => {
        attemptStatus = 'running';
        throw new Error('start response was lost after queueing');
      },
    );

    await expect(
      dispatcher.dispatchRegisteredAttempt(releasePublicationId),
    ).rejects.toBeInstanceOf(WorkshopPublicationWorkflowDispatchError);
    expect(recordWorkflowStartFailure).toHaveBeenCalledTimes(1);
    expect(attemptStatus).toBe('running');
  });

  it('fails closed when preparation binds a different publication', async () => {
    const recordWorkflowStartFailure = jest.fn(async (
      _record: Parameters<
        WorkshopPublicationWorkflowDispatchService['recordWorkflowStartFailure']
      >[0],
    ) => undefined);
    const startWorkflow = jest.fn(async (_input: unknown) => ({ runId: 'run-unused' }));
    const dispatcher = createWorkshopPublicationWorkflowDispatcher(
      dispatchService({
        prepareWorkflowDispatch: async () => ({
          status: 'ready',
          input: {
            releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37103',
            attemptId,
          },
        }),
        recordWorkflowStartFailure,
      }),
      startWorkflow,
    );

    await expect(
      dispatcher.dispatchRegisteredAttempt(releasePublicationId),
    ).rejects.toBeInstanceOf(WorkshopPublicationWorkflowDispatchError);
    expect(startWorkflow).not.toHaveBeenCalled();
    expect(recordWorkflowStartFailure).toHaveBeenCalledWith(
      expect.objectContaining({ releasePublicationId, attemptId }),
    );
  });

  it('keeps preparation failures behind the safe dispatch boundary', async () => {
    const dispatcher = createWorkshopPublicationWorkflowDispatcher(
      dispatchService({
        prepareWorkflowDispatch: async () => {
          throw new Error('database provider detail');
        },
      }),
      async (_input: unknown) => ({ runId: 'run-unused' }),
    );

    await expect(
      dispatcher.dispatchRegisteredAttempt(releasePublicationId),
    ).rejects.toEqual(
      expect.objectContaining({
        code: 'WORKSHOP_PUBLICATION_WORKFLOW_DISPATCH_FAILED',
      }),
    );
  });

  it('does not mark a successfully started run failed when registration fails', async () => {
    const recordWorkflowStartFailure = jest.fn(async (
      _record: Parameters<
        WorkshopPublicationWorkflowDispatchService['recordWorkflowStartFailure']
      >[0],
    ) => undefined);
    const dispatcher = createWorkshopPublicationWorkflowDispatcher(
      dispatchService({
        recordWorkflowStarted: async () => {
          throw new Error('database provider detail');
        },
        recordWorkflowStartFailure,
      }),
      async (_input: unknown) => ({ runId: 'run-late-registration' }),
    );

    await expect(
      dispatcher.dispatchRegisteredAttempt(releasePublicationId),
    ).rejects.toBeInstanceOf(WorkshopPublicationWorkflowDispatchError);
    expect(recordWorkflowStartFailure).not.toHaveBeenCalled();
  });

  it('fails safely for a malformed started handle without inventing a start failure', async () => {
    const recordWorkflowStarted = jest.fn(async () => undefined);
    const recordWorkflowStartFailure = jest.fn(async () => undefined);
    const dispatcher = createWorkshopPublicationWorkflowDispatcher(
      dispatchService({ recordWorkflowStarted, recordWorkflowStartFailure }),
      async (_input: unknown) => ({ providerRunId: 'run-hidden' }),
    );

    await expect(
      dispatcher.dispatchRegisteredAttempt(releasePublicationId),
    ).rejects.toBeInstanceOf(WorkshopPublicationWorkflowDispatchError);
    expect(recordWorkflowStarted).not.toHaveBeenCalled();
    expect(recordWorkflowStartFailure).not.toHaveBeenCalled();
  });
});
