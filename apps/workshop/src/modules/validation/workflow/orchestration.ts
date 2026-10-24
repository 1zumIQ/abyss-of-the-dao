import 'server-only';

import {
  validationExecutionWorkflowInputCodec,
  validationExecutionWorkflowResultCodec,
  type ValidationExecutionWorkflowResultEnvelopeV1,
} from '@/modules/validation/domain';

export type ValidationWorkflowSteps = Readonly<{
  /** `cause` keeps the rejected boundary's decoder issues. */
  fatal(message: string, cause?: unknown): never;
  execute(
    input: unknown,
  ): Promise<ValidationExecutionWorkflowResultEnvelopeV1>;
  settle(
    input: unknown,
  ): Promise<ValidationExecutionWorkflowResultEnvelopeV1>;
}>;

export async function runValidationWorkflow(
  persistedInput: unknown,
  steps: ValidationWorkflowSteps,
): Promise<ValidationExecutionWorkflowResultEnvelopeV1> {
  const decoded = validationExecutionWorkflowInputCodec.safeDecode(persistedInput);
  if (!decoded.success) {
    return steps.fatal('Validation Workflow durable boundary is invalid', decoded.error);
  }
  const input = validationExecutionWorkflowInputCodec.encode(decoded.data.data);
  try {
    const executed: unknown = await steps.execute(input);
    return validationExecutionWorkflowResultCodec.decode(executed);
  } catch {
    const settled: unknown = await steps.settle(input);
    return validationExecutionWorkflowResultCodec.decode(settled);
  }
}
