import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type {
  ClassifiedPublicationWorkflowFailure,
  PublicationFailureV1,
  PublicationWorkflowOperationPhase,
} from '@/modules/publication/domain';

import { executePublicationWorkflowOperation } from './step-execution';

const infrastructureFailure = Object.freeze({
  code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
  classification: 'infrastructure' as const,
  retryable: true,
  safeMessage: 'Publication infrastructure is temporarily unavailable',
});

function classifier<Phase extends PublicationWorkflowOperationPhase>(
  failure: PublicationFailureV1 = infrastructureFailure,
): Readonly<{
  classifyFailure(
    phase: Phase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
}> {
  return {
    classifyFailure: vi.fn(() => ({ failure, retryAfterMs: 2_000 })),
  };
}

describe('publication Workflow step execution policy', () => {
  it('validates and returns a completed service result', async () => {
    const service = classifier();
    const result = await executePublicationWorkflowOperation({
      service,
      phase: 'plan_objects',
      valueSchema: z.strictObject({ assetObjectCount: z.number().int() }),
      operation: async () => ({ assetObjectCount: 2 }),
      attempt: 1,
      maxRetries: 3,
    });

    expect(result).toEqual({
      status: 'completed',
      value: { assetObjectCount: 2 },
    });
    expect(service.classifyFailure).not.toHaveBeenCalled();
  });

  it('returns a safe retry directive while the retry budget remains', async () => {
    const raw = new Error('private pathname and provider token');
    const service = classifier();
    const result = await executePublicationWorkflowOperation({
      service,
      phase: 'publish_assets',
      valueSchema: z.object({ verifiedCount: z.number() }),
      operation: async () => Promise.reject(raw),
      attempt: 3,
      maxRetries: 3,
    });

    expect(service.classifyFailure).toHaveBeenCalledWith('publish_assets', raw);
    expect(result).toEqual({
      status: 'retry',
      failure: infrastructureFailure,
      retryAfterMs: 2_000,
    });
    expect(JSON.stringify(result)).not.toContain(raw.message);
  });

  it('returns a safe failure after the retry budget is exhausted', async () => {
    const result = await executePublicationWorkflowOperation({
      service: classifier(),
      phase: 'build_artifact',
      valueSchema: z.object({ artifactSha256: z.string() }),
      operation: async () => {
        throw new Error('signing provider detail');
      },
      attempt: 4,
      maxRetries: 3,
    });

    expect(result).toEqual({ status: 'failed', failure: infrastructureFailure });
    expect(JSON.stringify(result)).not.toContain('signing provider detail');
  });

  it('uses the Registry classifier for a Registry-owned phase', async () => {
    const raw = new Error('private current pointer detail');
    const service = classifier<'publish_registry_snapshot'>();
    await executePublicationWorkflowOperation({
      service,
      phase: 'publish_registry_snapshot',
      valueSchema: z.object({ releaseId: z.string() }),
      operation: async () => Promise.reject(raw),
      attempt: 1,
      maxRetries: 0,
    });

    expect(service.classifyFailure).toHaveBeenCalledWith(
      'publish_registry_snapshot',
      raw,
    );
  });

  it('does not retry a nonretryable identity conflict', async () => {
    const failure = Object.freeze({
      code: 'PUBLICATION_OBJECT_IDENTITY_CONFLICT',
      classification: 'object_verification' as const,
      retryable: false,
      safeMessage: 'An immutable publication object has conflicting content',
    });
    const result = await executePublicationWorkflowOperation({
      service: classifier(failure),
      phase: 'publish_assets',
      valueSchema: z.object({ verifiedCount: z.number() }),
      operation: async () => {
        throw new Error('etag detail');
      },
      attempt: 1,
      maxRetries: 3,
    });

    expect(result).toEqual({ status: 'failed', failure });
  });

  it('fails safely when the classifier itself is invalid', async () => {
    const result = await executePublicationWorkflowOperation({
      service: {
        classifyFailure() {
          throw new Error('classifier implementation detail');
        },
      },
      phase: 'finalize_publication',
      valueSchema: z.object({ releaseId: z.string() }),
      operation: async () => {
        throw new Error('database provider detail');
      },
      attempt: 1,
      maxRetries: 3,
    });

    expect(result).toEqual({
      status: 'failed',
      failure: {
        code: 'PUBLICATION_FAILURE_CLASSIFICATION_FAILED',
        classification: 'configuration',
        retryable: false,
        safeMessage: 'Publication failure handling is misconfigured',
      },
    });
    expect(JSON.stringify(result)).not.toContain('provider detail');
  });
});
