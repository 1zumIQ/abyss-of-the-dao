export type CryptoFailureReason =
  | 'CRYPTO_UNAVAILABLE'
  | 'CRYPTO_ALGORITHM_UNSUPPORTED'
  | 'CRYPTO_OPERATION_FAILED';

export type CryptoAlgorithm = 'Ed25519' | 'P-256' | 'SHA-256';
export type CryptoOperation =
  | 'digest'
  | 'export-key'
  | 'generate-key'
  | 'import-key'
  | 'sign'
  | 'verify';

/** Runtime failure, never evidence that signed content is invalid. Cause is local only. */
export class CryptoOperationError extends Error {
  readonly _tag = 'CryptoOperationError' as const;
  readonly code = 'CRYPTO_FAILED' as const;

  constructor(
    readonly reason: CryptoFailureReason,
    readonly algorithm: CryptoAlgorithm,
    readonly operation: CryptoOperation,
    options?: ErrorOptions,
  ) {
    super('Cryptographic operation could not run', options);
    this.name = 'CryptoOperationError';
  }
}

export function exceptionName(error: unknown): string | undefined {
  // DOMExceptions may originate in another realm. Never copy their messages to diagnostics.
  try {
    return typeof error === 'object' && error !== null && 'name' in error
      && typeof error.name === 'string' ? error.name : undefined;
  } catch {
    // A value that refuses inspection states no name.
    return undefined;
  }
}

export function operationFailure(
  error: unknown,
  algorithm: CryptoAlgorithm,
  operation: CryptoOperation,
): CryptoOperationError {
  if (error instanceof CryptoOperationError) return error;
  return new CryptoOperationError(
    exceptionName(error) === 'NotSupportedError'
      ? 'CRYPTO_ALGORITHM_UNSUPPORTED' : 'CRYPTO_OPERATION_FAILED',
    algorithm,
    operation,
    { cause: error },
  );
}
