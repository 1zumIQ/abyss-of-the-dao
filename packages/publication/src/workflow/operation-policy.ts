import 'server-only';

export class PublicationWorkflowBoundaryError extends Error {
  readonly _tag = 'PublicationWorkflowBoundaryError';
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

/**
 * Every publication Workflow step retries three times after its first
 * attempt, a second apart unless the classified failure names its own delay.
 */
export const PUBLICATION_WORKFLOW_STEP_RETRIES = Object.freeze({
  limit: 3,
  backoff: 'constant' as const,
  delay: ({ error }: Readonly<{ error: Error }>) => (
    error instanceof PublicationWorkflowRetryError
      ? error.retryAfterMs ?? 1_000
      : 1_000
  ),
});
