import 'server-only';

import type {
  PublicationFailureV1,
  PublicationWorkflowFailurePhaseContextV1,
} from '@daoyuan/publication/domain';
import {
  publicationFailureClassificationSchema,
  publicationFailureCodeSchema,
  publicationWorkflowOperationPhaseSchema,
} from '@daoyuan/publication/domain';
import {
  sanitizedWorkshopErrorSchema,
  type SanitizedWorkshopError,
} from '@daoyuan/workshop-observability/failure';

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
    phase: PublicationWorkflowFailurePhaseContextV1,
    failure: PublicationFailureV1,
    options?: ErrorOptions,
  ) {
    super('Release publication failed safely', options);
    this.code = failure.code;
    this.classification = failure.classification;
    this.phase = phase.phase;
    this.retryable = failure.retryable;
    const projection = sanitizedWorkshopErrorSchema.safeParse({
      kind: 'PublicationWorkflowTerminalError',
      code: failure.code,
      classification: failure.classification,
      phase: phase.phase,
      retryable: failure.retryable,
    });
    if (projection.success) terminalProjections.set(this, projection.data);
  }
}

export function projectPublicationWorkflowError(
  error: unknown,
): SanitizedWorkshopError {
  if (typeof error !== 'object' || error === null) {
    return runtimeProjection;
  }
  try {
    const projection = terminalProjections.get(error);
    if (projection === undefined) return runtimeProjection;
    const code = publicationFailureCodeSchema.safeParse(projection.code);
    const classification = publicationFailureClassificationSchema.safeParse(
      projection.classification,
    );
    const phase = publicationWorkflowOperationPhaseSchema.safeParse(projection.phase);
    if (!code.success || !classification.success || !phase.success) {
      return runtimeProjection;
    }
    return Object.freeze({
      kind: 'PublicationWorkflowTerminalError',
      code: code.data,
      classification: classification.data,
      phase: phase.data,
      retryable: projection.retryable === true,
    });
  } catch {
    return runtimeProjection;
  }
}
