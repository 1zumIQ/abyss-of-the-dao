import 'server-only';

import type { z } from 'zod';

import {
  classifiedPublicationWorkflowFailureSchema,
  type ClassifiedPublicationWorkflowFailure,
  type PublicationWorkflowOperationPhase,
  type PublicationWorkflowStepExecution,
} from '@daoyuan/publication/domain';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server';
import { traceOperation } from '@daoyuan/monitoring/tracing';

type PublicationWorkflowFailureClassifier<Phase> = Readonly<{
  classifyFailure(
    phase: Phase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
}>;

export function classifyPublicationWorkflowOperationFailure<Phase>(
  service: PublicationWorkflowFailureClassifier<Phase>,
  phase: Phase,
  error: unknown,
): ClassifiedPublicationWorkflowFailure | null {
  let classifiedValue: unknown;
  try {
    classifiedValue = service.classifyFailure(phase, error);
  } catch {
    classifiedValue = null;
  }
  const classified = classifiedPublicationWorkflowFailureSchema.safeParse(
    classifiedValue,
  );
  return classified.success ? classified.data : null;
}

export async function executePublicationWorkflowOperation<
  Value,
  Phase extends PublicationWorkflowOperationPhase,
>(options: Readonly<{
  service: PublicationWorkflowFailureClassifier<Phase>;
  phase: Phase;
  valueSchema: z.ZodType<Value>;
  operation: () => Promise<unknown>;
  attempt: number;
  /** Provider execution identity, reported with failures of this attempt. */
  workflowRunId?: string;
  maxRetries: number;
  waitingFailureCode?: string;
}>): Promise<PublicationWorkflowStepExecution<Value>> {
  try {
    return Object.freeze({
      status: 'completed' as const,
      value: await traceOperation(`publication.${options.phase}`, async () => (
        options.valueSchema.parse(await options.operation())
      ), { 'daoyuan.attempt': options.attempt }),
    });
  } catch (error) {
    // Only the classified failure survives the durable step boundary; report
    // the original exception here, inside the attempt that observed it.
    const report = (
      level: 'warning' | 'error',
      operation: string,
      classified?: ClassifiedPublicationWorkflowFailure,
    ) => reportWorkshopFailure(error, {
      level,
      boundary: 'workflow',
      subsystem: 'publication',
      operation,
      attempt: options.attempt,
      ...(options.workflowRunId === undefined ? {} : { executionId: options.workflowRunId }),
      ...(classified === undefined ? {} : {
        retryable: classified.failure.retryable,
        errorProjection: {
          kind: 'PublicationWorkflowOperationError',
          code: classified.failure.code,
          classification: classified.failure.classification,
          phase: options.phase,
          retryable: classified.failure.retryable,
        },
      }),
    });
    const classified = classifyPublicationWorkflowOperationFailure(
      options.service,
      options.phase,
      error,
    );
    if (classified === null) {
      report('error', `classify_${options.phase}`);
      return Object.freeze({
        status: 'failed' as const,
        failure: Object.freeze({
          code: 'PUBLICATION_FAILURE_CLASSIFICATION_FAILED',
          classification: 'configuration' as const,
          retryable: false,
          safeMessage: 'Publication failure handling is misconfigured',
        }),
      });
    }
    if (
      classified.failure.code === options.waitingFailureCode
      && classified.failure.retryable
    ) {
      if (classified.retryAfterMs === undefined) {
        return Object.freeze({
          status: 'failed' as const,
          failure: Object.freeze({
            code: 'PUBLICATION_FAILURE_CLASSIFICATION_FAILED',
            classification: 'configuration' as const,
            retryable: false,
            safeMessage: 'Publication failure handling is misconfigured',
          }),
        });
      }
      return Object.freeze({
        status: 'waiting' as const,
        retryAfterMs: classified.retryAfterMs,
      });
    }
    if (
      classified.failure.retryable
      && options.attempt <= options.maxRetries
    ) {
      report('warning', `retry_${options.phase}`, classified);
      return Object.freeze({
        status: 'retry' as const,
        failure: classified.failure,
        ...(classified.retryAfterMs === undefined
          ? {}
          : { retryAfterMs: classified.retryAfterMs }),
      });
    }
    report('error', `fail_${options.phase}`, classified);
    return Object.freeze({
      status: 'failed' as const,
      failure: classified.failure,
    });
  }
}
