import { afterEach, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import {
  publicationWorkflowArtifactResultSchema,
  type ClassifiedPublicationWorkflowFailure,
  type PublicationWorkflowOperationPhase,
} from '@daoyuan/publication/domain';
import {
  type PublicationFailureV1,
} from '@daoyuan/publication/domain/shared';

import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { executePublicationWorkflowOperation } from './step-execution';
import { readRelatedFailures } from '@daoyuan/effect-kit/failure-run';
import { runPromise } from '@daoyuan/effect-kit/run';

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
  vi.restoreAllMocks();
});

function captureReports(): SanitizedWorkshopFailure[] {
  const reports: SanitizedWorkshopFailure[] = [];
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  installWorkshopFailureReporter((error, context) => {
    const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
    if (report) reports.push(report);
    return report;
  });
  return reports;
}

const infrastructureFailure = Object.freeze({
  code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
  classification: 'infrastructure' as const,
  retryable: true,
  safeMessage: 'Publication infrastructure is temporarily unavailable',
});

function classifier(
  failure: PublicationFailureV1 = infrastructureFailure,
): Readonly<{
  classifyFailure(
    phase: PublicationWorkflowOperationPhase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
}> {
  return {
    classifyFailure: vi.fn(() => ({ failure, retryAfterMs: 2_000 })),
  };
}

describe('publication Workflow step execution policy', () => {
  it('classifies an invalid service result instead of persisting a completed step', async () => {
    const service = classifier();
    const result = await runPromise(executePublicationWorkflowOperation({
      service,
      phase: 'build_artifact',
      valueSchema: publicationWorkflowArtifactResultSchema,
      operation: async () => ({ assetObjectCount: -1, artifactSha256: 'a'.repeat(64), byteLength: 512 }),
      executionId: 'publication-run',
      attempt: 4,
      finalAttempt: true,
    }));

    expect(result).toEqual({ status: 'failed', failure: infrastructureFailure });
    expect(service.classifyFailure).toHaveBeenCalledWith('build_artifact', expect.any(z.ZodError));
  });

  it('returns a safe retry directive while the Workflow step will retry', async () => {
    const raw = new Error('private pathname and provider token');
    const service = classifier();
    const result = await runPromise(executePublicationWorkflowOperation({
      service,
      phase: 'publish_assets',
      valueSchema: z.object({ verifiedCount: z.number() }),
      operation: async () => Promise.reject(raw),
      executionId: 'publication-run',
      attempt: 3,
      finalAttempt: false,
    }));

    expect(service.classifyFailure).toHaveBeenCalledWith('publish_assets', raw);
    expect(result).toEqual({
      status: 'retry',
      failure: infrastructureFailure,
      retryAfterMs: 2_000,
      cause: raw,
    });
    expect(JSON.stringify(result)).not.toContain(raw.message);
  });

  it('returns a safe failure on the final Workflow step attempt', async () => {
    const result = await runPromise(executePublicationWorkflowOperation({
      service: classifier(),
      phase: 'build_artifact',
      valueSchema: z.object({ artifactSha256: z.string() }),
      operation: async () => {
        throw new Error('signing provider detail');
      },
      executionId: 'publication-run',
      attempt: 4,
      finalAttempt: true,
    }));

    expect(result).toEqual({ status: 'failed', failure: infrastructureFailure });
    expect(JSON.stringify(result)).not.toContain('signing provider detail');
  });

  it('does not retry a nonretryable identity conflict', async () => {
    const failure = Object.freeze({
      code: 'PUBLICATION_OBJECT_IDENTITY_CONFLICT',
      classification: 'object_verification' as const,
      retryable: false,
      safeMessage: 'An immutable publication object has conflicting content',
    });
    const result = await runPromise(executePublicationWorkflowOperation({
      service: classifier(failure),
      phase: 'publish_assets',
      valueSchema: z.object({ verifiedCount: z.number() }),
      operation: async () => {
        throw new Error('etag detail');
      },
      executionId: 'publication-run',
      attempt: 1,
      finalAttempt: false,
    }));

    expect(result).toEqual({ status: 'failed', failure });
  });

  it('reports each original failure once with its attempt and Workflow instance', async () => {
    const reports = captureReports();
    const executionId = 'publication-01890d57-02d8-7cc1-98a1-123456789a00';
    const run = (attempt: number) => runPromise(executePublicationWorkflowOperation({
      service: classifier(),
      phase: 'build_artifact',
      valueSchema: z.object({ artifactSha256: z.string() }),
      operation: async () => { throw new Error('private signing provider detail'); },
      attempt,
      executionId,
      finalAttempt: attempt === 2,
    }));
    await run(1);
    await run(2);

    expect(reports.map(report => [report.level, report.operation, report.attempt, report.terminal])).toEqual([
      ['warning', 'retry_build_artifact', 1, false],
      ['error', 'fail_build_artifact', 2, true],
    ]);
    expect(reports[1]).toMatchObject({
      boundary: 'workflow',
      executionId,
      retryable: true,
      error: {
        code: 'PUBLICATION_INFRASTRUCTURE_FAILED',
        classification: 'infrastructure',
        phase: 'build_artifact',
      },
    });
    expect(reports[1]).not.toHaveProperty('requestId');
    expect(JSON.stringify(reports)).not.toContain('private signing provider detail');
  });

  it('keeps the original failure diagnosable when classification itself fails', async () => {
    const reports = captureReports();
    const classifierBug = new Error('classifier bug');
    const raised = Object.assign(new Error('private'), { code: 'ECONNRESET' });
    const result = await runPromise(executePublicationWorkflowOperation({
      service: { classifyFailure: () => { throw classifierBug; } },
      phase: 'publish_assets',
      valueSchema: z.object({ verifiedCount: z.number() }),
      operation: async () => { throw raised; },
      executionId: 'publication-run',
      attempt: 1,
      finalAttempt: false,
    }));

    expect(result).toMatchObject({
      status: 'failed',
      failure: { code: 'PUBLICATION_FAILURE_CLASSIFICATION_FAILED' },
    });
    expect(reports).toEqual([expect.objectContaining({
      level: 'error',
      operation: 'classify_publish_assets',
      attempt: 1,
      error: expect.objectContaining({ classification: 'network_connection', code: 'ECONNRESET' }),
    })]);
    expect(readRelatedFailures(raised)).toEqual([classifierBug]);
  });
});
