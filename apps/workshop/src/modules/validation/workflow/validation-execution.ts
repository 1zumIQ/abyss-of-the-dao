import 'server-only';

import { FatalError } from 'workflow';

import type {
  ValidationExecutionWorkflowResultEnvelopeV1,
} from '@/modules/validation/domain';
import {
  validationExecutionWorkflowInputCodec,
  validationExecutionWorkflowResultCodec,
} from '@/modules/validation/domain';
import {
  markWorkshopErrorReported,
  projectWorkshopError,
} from '@/platform/observability';

import {
  executeValidationRunStep,
  reportValidationWorkflowTerminalFailureStep,
  settleValidationRunStep,
} from './steps';

export async function validationExecutionWorkflow(
  persistedInput: unknown,
): Promise<ValidationExecutionWorkflowResultEnvelopeV1> {
  'use workflow';

  try {
    const decoded = validationExecutionWorkflowInputCodec.safeDecode(persistedInput);
    if (!decoded.success) {
      throw new FatalError('Validation Workflow durable boundary is invalid');
    }
    const input = validationExecutionWorkflowInputCodec.encode(decoded.data.data);
    try {
      const executed: unknown = await executeValidationRunStep(input);
      return validationExecutionWorkflowResultCodec.decode(executed);
    } catch {
      const settled: unknown = await settleValidationRunStep(input);
      return validationExecutionWorkflowResultCodec.decode(settled);
    }
  } catch (error) {
    try {
      const reported = await reportValidationWorkflowTerminalFailureStep(
        projectWorkshopError(error),
      );
      if (reported) markWorkshopErrorReported(error, 'error');
    } catch {
      // The framework remains the fallback owner if the reporting step fails.
    }
    throw error;
  }
}
