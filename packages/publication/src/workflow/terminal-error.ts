import 'server-only';

import type {
  PublicationFailureV1,
} from '@daoyuan/publication/domain/shared';
import type {
  PublicationWorkflowOperationPhase,
} from '@daoyuan/publication/domain';
import {
  sanitizedWorkshopErrorSchema,
  type SanitizedWorkshopError,
} from '@daoyuan/workshop-observability/failure/contract';

const terminalProjections = new WeakMap<object, SanitizedWorkshopError>();
const runtimeProjection = Object.freeze({
  kind: 'PublicationWorkflowRuntimeError',
  code: 'PUBLICATION_WORKFLOW_RUNTIME_FAILED',
});

export class PublicationWorkflowTerminalError extends Error {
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
    const projection = sanitizedWorkshopErrorSchema.safeParse({
      kind: 'PublicationWorkflowTerminalError',
      code: failure.code,
      classification: failure.classification,
      phase,
      retryable: failure.retryable,
    });
    if (projection.success) terminalProjections.set(this, Object.freeze(projection.data));
  }
}

export function projectPublicationWorkflowError(
  error: unknown,
): SanitizedWorkshopError {
  if (typeof error !== 'object' || error === null) {
    return runtimeProjection;
  }
  return terminalProjections.get(error) ?? runtimeProjection;
}
