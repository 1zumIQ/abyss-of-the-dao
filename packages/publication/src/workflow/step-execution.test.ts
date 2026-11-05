import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';

import type {
  ClassifiedPublicationWorkflowFailure,
  PublicationFailureV1,
  PublicationWorkflowOperationPhase,
} from '@daoyuan/publication/domain';

import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { executePublicationWorkflowOperation } from './step-execution';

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
      phase: 'build_artifact',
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

  it('keeps Registry queue waiting outside the transient retry budget', async () => {
    const queueBusy = Object.freeze({
      code: 'REGISTRY_PUBLICATION_QUEUE_BUSY',
      classification: 'infrastructure' as const,
      retryable: true,
      safeMessage: 'Registry publication is waiting for the current writer',
    });
    const result = await executePublicationWorkflowOperation({
      service: classifier(queueBusy),
      phase: 'publish_registry_snapshot',
      valueSchema: z.object({ releaseId: z.string() }),
      operation: async () => {
        throw new Error('active Registry writer');
      },
      attempt: 99,
      maxRetries: 3,
      waitingFailureCode: queueBusy.code,
    });

    expect(result).toEqual({ status: 'waiting', retryAfterMs: 2_000 });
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

  it('reports each original failure once with its attempt and Workflow instance', async () => {
    const reports = captureReports();
    const workflowRunId = 'publication-01890d57-02d8-7cc1-98a1-123456789a00';
    const run = (attempt: number) => executePublicationWorkflowOperation({
      service: classifier(),
      phase: 'build_artifact',
      valueSchema: z.object({ artifactSha256: z.string() }),
      operation: async () => { throw new Error('private signing provider detail'); },
      attempt,
      workflowRunId,
      maxRetries: 1,
    });
    await run(1);
    await run(2);

    expect(reports.map(report => [report.level, report.operation, report.attempt])).toEqual([
      ['warning', 'retry_build_artifact', 1],
      ['error', 'fail_build_artifact', 2],
    ]);
    expect(reports[1]).toMatchObject({
      boundary: 'workflow',
      executionId: workflowRunId,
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
    const result = await executePublicationWorkflowOperation({
      service: { classifyFailure: () => { throw new Error('classifier bug'); } },
      phase: 'publish_assets',
      valueSchema: z.object({ verifiedCount: z.number() }),
      operation: async () => { throw Object.assign(new Error('private'), { code: 'ECONNRESET' }); },
      attempt: 1,
      maxRetries: 3,
    });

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
  });
});
