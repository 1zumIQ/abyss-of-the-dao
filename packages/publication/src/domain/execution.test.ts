import { describe, expect, it } from 'vitest';

import {
  publicationWorkflowAssetWorkStepInputCodec,
  publicationWorkflowFailureRecordSchema,
  publicationWorkflowInputCodec,
} from './execution';
import { projectVisiblePublicationState } from './visible-state';

const input = {
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
};
const objectId = '019b1022-8a8e-7a86-96e8-3d458ac37105';
const artifactFailure = {
  code: 'PUBLICATION_BUILD_FAILED',
  classification: 'artifact_build',
  retryable: false,
  safeMessage: 'The artifact could not be built safely',
};

describe('publication execution contracts', () => {
  it('binds asset work to a publication, attempt and immutable object', () => {
    const data = { ...input, objectId };
    expect(publicationWorkflowAssetWorkStepInputCodec.decode({
      schemaVersion: 1,
      data: { ...data, extra: 'ignored' },
    }).data).toEqual(data);
    expect(publicationWorkflowAssetWorkStepInputCodec.safeDecode({
      schemaVersion: 1,
      data: input,
    }).success).toBe(false);
    expect(publicationWorkflowInputCodec.safeDecode({
      schemaVersion: 2,
      data: input,
    }).success).toBe(false);
  });

  it('does not allow an artifact failure to settle an attempt before it starts', () => {
    expect(publicationWorkflowFailureRecordSchema.safeParse({
      address: input,
      phase: 'register_attempt',
      failure: artifactFailure,
    }).success).toBe(false);
    expect(publicationWorkflowFailureRecordSchema.safeParse({
      address: input,
      phase: 'build_artifact',
      failure: artifactFailure,
    }).success).toBe(true);
  });
});

describe('visible publication state', () => {
  const base = { activityUpdatedAt: '2026-08-20T00:00:00.000Z', activeAttemptId: null };

  it.each([
    ['pending', 'failed', true, true],
    ['failed', 'pending', null, false],
    ['failed', 'failed', false, false],
  ] as const)(
    'projects aggregate %s with latest %s and retryable failure %s',
    (aggregateStatus, status, latestAttemptFailureRetryable, canRetry) => {
      expect(projectVisiblePublicationState({
        ...base,
        aggregateStatus,
        latestAttemptFailureRetryable,
        latestAttempt: { attemptId: input.attemptId, status },
      })).toEqual({ status, canRetry, updatedAt: base.activityUpdatedAt });
    },
  );

  it('exposes only the running attempt named by the aggregate', () => {
    const facts = {
      ...base,
      aggregateStatus: 'running',
      activeAttemptId: input.attemptId,
      latestAttemptFailureRetryable: null,
      latestAttempt: { attemptId: input.attemptId, status: 'running' },
    } as const;
    expect(projectVisiblePublicationState(facts).canRetry).toBe(false);
    // The facts above project cleanly, so the moved fence is the only fault.
    expect(() => projectVisiblePublicationState({
      ...facts,
      activeAttemptId: objectId,
    })).toThrow(TypeError);
  });
});
