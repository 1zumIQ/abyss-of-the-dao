import 'server-only';

import {
  validationExecutionWorkflowResultCodec,
  type ValidationExecutionWorkflowResultEnvelopeV1,
} from '@daoyuan/validation/domain';
import * as Data from 'effect/Data';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export type ValidationWorkflowSteps = Readonly<{
  execute(): Promise<unknown>;
  settle(): Promise<unknown>;
  /** The run goes on to settle after an execute result it cannot read, so no later failure names it. */
  reportInvalidResult(error: ValidationWorkflowResultInvalid): void;
}>;

/** A step returned, or Workflows replayed, a result this build cannot decode. */
export class ValidationWorkflowResultInvalid extends Data.TaggedError('ValidationWorkflowResultInvalid')<{
  readonly stage: 'execute' | 'settle';
  readonly cause: unknown;
}> {
  readonly reason = 'result-invalid';
}

export function runValidationWorkflow(
  steps: ValidationWorkflowSteps,
): Promise<ValidationExecutionWorkflowResultEnvelopeV1 | null> {
  const run = (stage: 'execute' | 'settle') => portStep(() => steps[stage]()).pipe(
    Effect.flatMap((result) => Effect.try({
      try: () => (result === null ? null : validationExecutionWorkflowResultCodec.decode(result)),
      catch: (cause) => new ValidationWorkflowResultInvalid({ stage, cause }),
    })),
  );
  return runPromise(run('execute').pipe(Effect.catch((error) => {
    // Each attempt of the execute step reported its own failure; its unreadable result was seen only here.
    if (error instanceof ValidationWorkflowResultInvalid) steps.reportInvalidResult(error);
    return run('settle');
  })));
}
