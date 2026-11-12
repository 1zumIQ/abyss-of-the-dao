import 'server-only';

import {
  validationExecutionWorkflowResultCodec,
  type ValidationExecutionWorkflowResultEnvelopeV1,
} from '@daoyuan/validation/domain';

export type ValidationWorkflowSteps = Readonly<{
  execute(): Promise<unknown>;
  settle(): Promise<unknown>;
}>;

export async function runValidationWorkflow(
  steps: ValidationWorkflowSteps,
): Promise<ValidationExecutionWorkflowResultEnvelopeV1 | null> {
  try {
    const executed = await steps.execute();
    return executed === null ? null : validationExecutionWorkflowResultCodec.decode(executed);
  } catch {
    const settled = await steps.settle();
    return settled === null ? null : validationExecutionWorkflowResultCodec.decode(settled);
  }
}
