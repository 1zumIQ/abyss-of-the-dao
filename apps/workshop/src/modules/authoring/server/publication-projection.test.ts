import { createHash } from 'node:crypto';

import { requireCanonicalJson } from '@daoyuan/schema/canonical-json';
import { describe, expect, it } from 'vitest';

import { publicationFailureCodec } from '@/modules/publication/domain';

import {
  projectAuthorPublication,
  projectAuthorPublicationStage,
} from './publication-projection';

function canonicalHash(value: unknown): string {
  return createHash('sha256')
    .update(requireCanonicalJson(value), 'utf8')
    .digest('hex');
}

describe('author publication projection', () => {
  it('derives transient authoring stages from visible publication facts', () => {
    expect(projectAuthorPublicationStage('approved', 'pending')).toBe('approved');
    expect(projectAuthorPublicationStage('approved', 'running')).toBe('publishing');
    expect(projectAuthorPublicationStage('approved', 'failed')).toBe('publish_failed');
    expect(projectAuthorPublicationStage('published', 'succeeded')).toBe('published');
    expect(() => projectAuthorPublicationStage('approved', 'succeeded')).toThrow();
    expect(() => projectAuthorPublicationStage('published', 'failed')).toThrow();
  });

  it('shows the latest failed attempt while the aggregate is still pending', () => {
    const failureEnvelope = publicationFailureCodec.encode({
      code: 'PUBLICATION_WORKFLOW_START_FAILED',
      classification: 'workflow_start',
      retryable: true,
      safeMessage: 'The publication workflow could not be started',
    });

    expect(projectAuthorPublication({
      releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac39101',
      version: '1.0.0',
      createdAt: '2026-08-20T00:00:00.000Z',
      failureEnvelope,
      failureHash: canonicalHash(failureEnvelope),
      visibleState: {
        aggregateStatus: 'pending',
        leaseGeneration: 0,
        activeAttemptId: null,
        activeWorkflowRunId: null,
        leaseExpired: null,
        retryAvailableAt: null,
        activityUpdatedAt: '2026-08-20T00:01:00.000Z',
        latestAttempt: {
          attemptId: '019b1022-8a8e-7a86-96e8-3d458ac39102',
          status: 'failed',
          generation: null,
          workflowRunId: null,
        },
      },
    })).toMatchObject({
      status: 'failed',
      failure: {
        code: 'PUBLICATION_WORKFLOW_START_FAILED',
        retryable: true,
      },
      updatedAt: '2026-08-20T00:01:00.000Z',
    });
  });
});
