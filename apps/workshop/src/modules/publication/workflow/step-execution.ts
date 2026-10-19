import 'server-only';

import type { z } from 'zod';

import {
  classifiedPublicationWorkflowFailureSchema,
  type ClassifiedPublicationWorkflowFailure,
  type PublicationWorkflowOperationPhase,
  type PublicationWorkflowStepExecution,
} from '@/modules/publication/domain';
import { reportWorkshopFailure } from '@/platform/observability/server';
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
  maxRetries: number;
  waitingFailureCode?: string;
}>): Promise<PublicationWorkflowStepExecution<Value>> {
  try {
    return Object.freeze({
      status: 'completed' as const,
      value: await traceOperation(`publication.${options.phase}`, async () => (
        options.valueSchema.parse(await options.operation())
      )),
    });
  } catch (error) {
    const classified = classifyPublicationWorkflowOperationFailure(
      options.service,
      options.phase,
      error,
    );
    if (classified === null) {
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
      reportWorkshopFailure(error, {
        level: 'warning',
        boundary: 'workflow',
        subsystem: 'publication',
        operation: `retry_${options.phase}`,
        retryable: true,
      });
      return Object.freeze({
        status: 'retry' as const,
        failure: classified.failure,
        ...(classified.retryAfterMs === undefined
          ? {}
          : { retryAfterMs: classified.retryAfterMs }),
      });
    }
    return Object.freeze({
      status: 'failed' as const,
      failure: classified.failure,
    });
  }
}
