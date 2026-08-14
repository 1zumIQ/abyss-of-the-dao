import 'server-only';

const workshopBlobProviderConfigurationErrorIdentities = new WeakSet<object>();
const workshopBlobProtocolErrorIdentities = new WeakSet<object>();

export class WorkshopBlobProviderConfigurationError extends Error {
  readonly code = 'WORKSHOP_BLOB_PROVIDER_CONFIGURATION_INVALID';

  constructor(message?: string, options?: ErrorOptions) {
    super(message, options);
    workshopBlobProviderConfigurationErrorIdentities.add(this);
  }
}

export function isAuthenticWorkshopBlobProviderConfigurationError(
  error: unknown,
): error is WorkshopBlobProviderConfigurationError {
  return typeof error === 'object'
    && error !== null
    && workshopBlobProviderConfigurationErrorIdentities.has(error);
}

export class WorkshopBlobProtocolError extends Error {
  readonly code = 'WORKSHOP_BLOB_PROTOCOL_INVALID';

  constructor(readonly boundary: 'request' | 'policy' | 'provider') {
    super(`Workshop Blob ${boundary} is invalid`);
    this.name = 'WorkshopBlobProtocolError';
    workshopBlobProtocolErrorIdentities.add(this);
  }
}

export function isAuthenticWorkshopBlobProtocolError(
  error: unknown,
): error is WorkshopBlobProtocolError {
  return typeof error === 'object'
    && error !== null
    && workshopBlobProtocolErrorIdentities.has(error);
}

export class WorkshopBlobOperationTimeoutError extends Error {
  readonly code = 'WORKSHOP_BLOB_OPERATION_TIMEOUT';

  constructor() {
    super('Workshop Blob operation timed out');
    this.name = 'WorkshopBlobOperationTimeoutError';
  }
}

export class WorkshopBlobBodyTimeoutError extends Error {
  readonly code = 'WORKSHOP_BLOB_BODY_TIMEOUT';

  constructor(readonly timeoutMs: number) {
    super('Workshop Blob body transfer timed out');
    this.name = 'WorkshopBlobBodyTimeoutError';
  }
}

export class WorkshopBlobPreconditionFailedError extends Error {
  readonly code = 'WORKSHOP_BLOB_PRECONDITION_FAILED';

  constructor(options?: ErrorOptions) {
    super('Workshop Blob object precondition failed', options);
    this.name = 'WorkshopBlobPreconditionFailedError';
  }
}

export class WorkshopBlobRateLimitedError extends Error {
  readonly code = 'WORKSHOP_BLOB_RATE_LIMITED';

  constructor(
    readonly retryAfterMs?: number,
    options?: ErrorOptions,
  ) {
    super('Workshop Blob provider rate limited the operation', options);
    this.name = 'WorkshopBlobRateLimitedError';
  }
}
