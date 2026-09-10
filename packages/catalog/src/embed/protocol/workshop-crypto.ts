import { sha256 } from '@noble/hashes/sha2.js';
export type WorkshopCryptoFailureReason =
  | 'CRYPTO_UNAVAILABLE'
  | 'CRYPTO_ALGORITHM_UNSUPPORTED'
  | 'CRYPTO_OPERATION_FAILED';

type Algorithm = 'Ed25519' | 'SHA-256';
type Operation = 'import-key' | 'verify' | 'digest';

/** Runtime failure, never evidence that signed content is invalid. Cause is local only. */
export class WorkshopCryptoError extends Error {
  readonly code = 'WORKSHOP_CRYPTO_FAILED' as const;

  constructor(
    readonly reason: WorkshopCryptoFailureReason,
    readonly algorithm: Algorithm,
    readonly operation: Operation,
    options?: ErrorOptions,
  ) {
    super('Workshop security verification could not run', options);
    this.name = 'WorkshopCryptoError';
  }
}

function requireSubtle(algorithm: Algorithm, operation: Operation): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle;
  const method = operation === 'import-key' ? 'importKey' : operation;
  if (!subtle || typeof subtle[method] !== 'function') {
    throw new WorkshopCryptoError('CRYPTO_UNAVAILABLE', algorithm, operation);
  }
  return subtle;
}

function exceptionName(error: unknown): string | undefined {
  // DOMExceptions may originate in another realm. Never copy their messages to diagnostics.
  try {
    return typeof error === 'object' && error !== null && 'name' in error
      && typeof error.name === 'string' ? error.name : undefined;
  } catch {
    return undefined;
  }
}

function operationFailure(error: unknown, algorithm: Algorithm, operation: Operation): WorkshopCryptoError {
  if (error instanceof WorkshopCryptoError) return error;
  return new WorkshopCryptoError(
    exceptionName(error) === 'NotSupportedError'
      ? 'CRYPTO_ALGORITHM_UNSUPPORTED' : 'CRYPTO_OPERATION_FAILED',
    algorithm,
    operation,
    { cause: error },
  );
}

export async function digestWorkshopSha256(bytes: Uint8Array): Promise<ArrayBuffer> {
  try {
    // HTTP Tavern retains secure randomness but does not expose SubtleCrypto.
    // An available native implementation must still report execution failures.
    if (typeof globalThis.crypto?.subtle?.digest !== 'function') {
      return sha256(bytes).buffer;
    }
    return await requireSubtle('SHA-256', 'digest').digest(
      'SHA-256', Uint8Array.from(bytes).buffer,
    );
  } catch (error) {
    throw operationFailure(error, 'SHA-256', 'digest');
  }
}

export async function verifyWorkshopEd25519Signature(input: Readonly<{
  publicKeyBytes: Uint8Array;
  signatureBytes: Uint8Array;
  protectedBytes: Uint8Array;
}>): Promise<boolean> {
  if (input.publicKeyBytes.byteLength !== 32 || input.signatureBytes.byteLength !== 64) return false;
  let key: CryptoKey;
  try {
    key = await requireSubtle('Ed25519', 'import-key').importKey(
      'raw', Uint8Array.from(input.publicKeyBytes).buffer, 'Ed25519', false, ['verify'],
    );
  } catch (error) {
    // DataError identifies rejected key bytes; other failures did not establish invalidity.
    if (exceptionName(error) === 'DataError') return false;
    throw operationFailure(error, 'Ed25519', 'import-key');
  }
  try {
    return await requireSubtle('Ed25519', 'verify').verify(
      'Ed25519', key,
      Uint8Array.from(input.signatureBytes).buffer,
      Uint8Array.from(input.protectedBytes).buffer,
    );
  } catch (error) {
    throw operationFailure(error, 'Ed25519', 'verify');
  }
}
