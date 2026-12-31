import 'server-only';

import type { z } from 'zod';

import {
  classifiedPublicationWorkflowFailureSchema,
  type ClassifiedPublicationWorkflowFailure,
  type PublicationWorkflowOperationPhase,
  type PublicationWorkflowStepExecution,
} from '@daoyuan/publication/domain';
import { reportWorkshopFailure } from '@daoyuan/workshop-observability/server/reporter';
import { traceOperation } from '@daoyuan/monitoring/tracing';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';
import { readFailureKind, recordFailureRun } from '@daoyuan/effect-kit/failure-run';
import { runPromise } from '@daoyuan/effect-kit/run';

export type PublicationWorkflowOperationContext = Readonly<{
  /** The Workflow instance, reported with failures of this attempt. */
  executionId: string;
  /** The release publication, when the run's durable input names one. */
  workItemId?: string;
  attempt: number;
  /** The Workflow step will not retry this attempt. */
  finalAttempt: boolean;
}>;

export type PublicationWorkflowFailureClassifier<Phase> = Readonly<{
  classifyFailure(
    phase: Phase,
    error: unknown,
  ): ClassifiedPublicationWorkflowFailure;
}>;

function classifyPublicationWorkflowOperationFailure<Phase>(
  service: PublicationWorkflowFailureClassifier<Phase>,
  phase: Phase,
  error: unknown,
): ClassifiedPublicationWorkflowFailure | null {
  try {
    return classifiedPublicationWorkflowFailureSchema.parse(service.classifyFailure(phase, error));
  } catch (classifierError) {
    // The operation's failure stays the one reported, with the classifier's own beside it.
    recordFailureRun(error, { kind: readFailureKind(error) ?? 'failure', related: [classifierError] });
    return null;
  }
}

type PublicationWorkflowOperationOptions<Value, Phase> = PublicationWorkflowOperationContext & Readonly<{
  service: PublicationWorkflowFailureClassifier<Phase>;
  phase: Phase;
  valueSchema: z.ZodType<Value>;
  operation: () => Promise<unknown>;
}>;

/**
 * Runs one Workflow step operation inside its trace. A failure becomes the
 * step's classified outcome, so the Effect itself never fails.
 */
export function executePublicationWorkflowOperation<Value, Phase extends PublicationWorkflowOperationPhase>(
  options: PublicationWorkflowOperationOptions<Value, Phase>,
): Effect.Effect<PublicationWorkflowStepExecution<Value>> {
  return portStep((signal) => traceOperation(
    `publication.${options.phase}`,
    () => runPromise(
      portStep(options.operation).pipe(Effect.map((value) => options.valueSchema.parse(value))),
      { signal },
    ),
    { 'daoyuan.attempt': options.attempt },
  )).pipe(
    Effect.map((value): PublicationWorkflowStepExecution<Value> => Object.freeze({
      status: 'completed' as const,
      value,
    })),
    Effect.catch((error) => Effect.sync(() => operationFailureOutcome(options, error))),
    Effect.withSpan('publication.execute-publication-workflow-operation'),
  );
}

function operationFailureOutcome<Value, Phase extends PublicationWorkflowOperationPhase>(
  options: PublicationWorkflowOperationOptions<Value, Phase>,
  error: unknown,
): PublicationWorkflowStepExecution<Value> {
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
    terminal: level === 'error',
    executionId: options.executionId,
    ...(options.workItemId === undefined ? {} : { workItemId: options.workItemId }),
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
  if (classified.failure.retryable && !options.finalAttempt) {
    report('warning', `retry_${options.phase}`, classified);
    return Object.freeze({
      status: 'retry' as const,
      failure: classified.failure,
      cause: error,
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
