import 'server-only';

import type {
  PublicationFailureV1,
  PublicationWorkflowFailurePhaseContextV2,
} from '@/modules/publication/domain';
import {
  publicationFailureClassificationSchema,
  publicationFailureCodeSchema,
  publicationWorkflowOperationPhaseSchema,
} from '@/modules/publication/domain';
import {
  sanitizedWorkshopErrorSchema,
  type SanitizedWorkshopError,
} from '@/platform/observability';

const terminalProjections = new WeakMap<object, SanitizedWorkshopError>();

export class PublicationWorkflowTerminalError extends Error {
  readonly code: string;
  readonly classification: string;
  readonly phase: string;
  readonly retryable: boolean;

  constructor(
    phase: PublicationWorkflowFailurePhaseContextV2,
    failure: PublicationFailureV1,
  ) {
    super('Release publication failed safely');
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

export function projectPublicationWorkflowTerminalError(
  error: unknown,
): SanitizedWorkshopError {
  if (typeof error !== 'object' || error === null) {
    return Object.freeze({ kind: 'UnknownFailure' });
  }
  try {
    const projection = terminalProjections.get(error);
    if (projection === undefined) return Object.freeze({ kind: 'UnknownFailure' });
    const code = publicationFailureCodeSchema.safeParse(projection.code);
    const classification = publicationFailureClassificationSchema.safeParse(
      projection.classification,
    );
    const phase = publicationWorkflowOperationPhaseSchema.safeParse(projection.phase);
    if (!code.success || !classification.success || !phase.success) {
      return Object.freeze({ kind: 'UnknownFailure' });
    }
    return Object.freeze({
      kind: 'PublicationWorkflowTerminalError',
      code: code.data,
      classification: classification.data,
      phase: phase.data,
      retryable: projection.retryable === true,
    });
  } catch {
    return Object.freeze({ kind: 'UnknownFailure' });
  }
}
