import 'server-only';

import {
  validationExecutionWorkflowResultCodec,
  type ValidationExecutionWorkflowResultEnvelopeV1,
} from '@daoyuan/validation/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

export type ValidationWorkflowSteps = Readonly<{
  execute(): Promise<unknown>;
  settle(): Promise<unknown>;
}>;

export function runValidationWorkflow(
  steps: ValidationWorkflowSteps,
): Promise<ValidationExecutionWorkflowResultEnvelopeV1 | null> {
  const decode = (result: unknown) => result === null ? null : validationExecutionWorkflowResultCodec.decode(result);
  // Any failure of the execute step, or of its result, hands the run to the settle step.
  return runPromise(portStep(() => steps.execute()).pipe(
    Effect.map(decode),
    Effect.catchDefect(Effect.fail),
    Effect.catch(() => portStep(() => steps.settle()).pipe(Effect.map(decode))),
  ));
}
