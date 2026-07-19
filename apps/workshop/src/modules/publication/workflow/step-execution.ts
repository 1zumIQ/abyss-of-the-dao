import 'server-only';

import type { z } from 'zod';

import {
  classifiedPublicationWorkflowFailureSchema,
  type PublicationWorkflowFailurePhase,
  type PublicationWorkflowStepExecution,
  type WorkshopPublicationWorkflowStepService,
} from '@/modules/publication/domain';

export async function executePublicationWorkflowOperation<Value>(options: Readonly<{
  service: Pick<WorkshopPublicationWorkflowStepService, 'classifyFailure'>;
  phase: PublicationWorkflowFailurePhase;
  valueSchema: z.ZodType<Value>;
  operation: () => Promise<unknown>;
  attempt: number;
  maxRetries: number;
}>): Promise<PublicationWorkflowStepExecution<Value>> {
  try {
    return Object.freeze({
      status: 'completed' as const,
      value: options.valueSchema.parse(await options.operation()),
    });
  } catch (error) {
    let classifiedValue: unknown;
    try {
      classifiedValue = options.service.classifyFailure(options.phase, error);
    } catch {
      classifiedValue = null;
    }
    const classified = classifiedPublicationWorkflowFailureSchema.safeParse(
      classifiedValue,
    );
    if (!classified.success) {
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
      classified.data.failure.retryable
      && options.attempt <= options.maxRetries
    ) {
      return Object.freeze({
        status: 'retry' as const,
        failure: classified.data.failure,
        ...(classified.data.retryAfterMs === undefined
          ? {}
          : { retryAfterMs: classified.data.retryAfterMs }),
      });
    }
    return Object.freeze({
      status: 'failed' as const,
      failure: classified.data.failure,
    });
  }
}
