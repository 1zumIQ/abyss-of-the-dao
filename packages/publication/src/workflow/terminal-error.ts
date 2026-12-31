import 'server-only';

import type {
  PublicationFailureV1,
} from '@daoyuan/publication/domain/shared';
import type {
  PublicationWorkflowOperationPhase,
} from '@daoyuan/publication/domain';
import { projectWorkshopError } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopError } from '@daoyuan/workshop-observability/failure/contract';

const runtimeProjection = Object.freeze({
  kind: 'PublicationWorkflowRuntimeError',
  code: 'PUBLICATION_WORKFLOW_RUNTIME_FAILED',
});

export class PublicationWorkflowTerminalError extends Error {
  readonly _tag = 'PublicationWorkflowTerminalError';
  readonly code: string;
  readonly classification: string;
  readonly phase: string;
  readonly retryable: boolean;

  constructor(
    phase: PublicationWorkflowOperationPhase,
    failure: PublicationFailureV1,
    options?: ErrorOptions,
  ) {
    super('Release publication failed safely', options);
    this.code = failure.code;
    this.classification = failure.classification;
    this.phase = phase;
    this.retryable = failure.retryable;
  }
}

/** A failure no owner named ended the run in its own code or in the runtime. */
export function projectPublicationWorkflowError(
  error: unknown,
): SanitizedWorkshopError {
  const projection = projectWorkshopError(error);
  if (error instanceof PublicationWorkflowTerminalError) {
    const { classification, phase, retryable } = error;
    return { ...projection, classification, phase, retryable };
  }
  return projection.kind === 'UnknownFailure' ? runtimeProjection : projection;
}
