import 'server-only';

export const PUBLICATION_WORKFLOW_STEP_MAX_RETRIES = 3;

export class PublicationWorkflowBoundaryError extends Error {
  readonly code = 'PUBLICATION_WORKFLOW_BOUNDARY_INVALID';

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'PublicationWorkflowBoundaryError';
  }
}

export class PublicationWorkflowRetryError extends Error {
  readonly code = 'PUBLICATION_WORKFLOW_RETRY';

  constructor(
    message: string,
    readonly retryAfterMs?: number,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'PublicationWorkflowRetryError';
  }
}
