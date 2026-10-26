import 'server-only';

export const VALIDATION_WORKFLOW_STEP_MAX_RETRIES = 2;

export class ValidationWorkflowBoundaryError extends Error {
  readonly code = 'VALIDATION_WORKFLOW_BOUNDARY_INVALID';

  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ValidationWorkflowBoundaryError';
  }
}

export class ValidationWorkflowRetryError extends Error {
  readonly code = 'VALIDATION_WORKFLOW_RETRY';

  constructor(readonly retryAfterMs: number, options?: ErrorOptions) {
    super('Validation execution is waiting for a durable database claim', options);
    this.name = 'ValidationWorkflowRetryError';
  }
}
