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

type Ed25519Input = Readonly<{
  publicKeyBytes: Uint8Array;
  signatureBytes: Uint8Array;
  protectedBytes: Uint8Array;
}>;

export async function verifyWorkshopEd25519Signature(input: Ed25519Input): Promise<boolean> {
  if (input.publicKeyBytes.byteLength !== 32 || input.signatureBytes.byteLength !== 64) return false;
  try {
    return await verifyNativeEd25519(input);
  } catch (error) {
    // Only a missing SubtleCrypto or a rejected algorithm selects the fallback; native
    // execution faults keep their classification.
    if (error instanceof WorkshopCryptoError && error.reason !== 'CRYPTO_OPERATION_FAILED') {
      return verifyFallbackEd25519(input, error);
    }
    throw error;
  }
}

// Android WebView before Chrome 137 lacks WebCrypto Ed25519, and HTTP Tavern hosts lack
// SubtleCrypto. The fallback loads on demand and accepts a subset of what WebCrypto accepts:
// RFC 8032 strict decoding (canonical y < p, S < L, no small-order A), plus prime-order A and R
// so the library's cofactored equation agrees with the specification's cofactorless one.
async function verifyFallbackEd25519(input: Ed25519Input, nativeFailure: WorkshopCryptoError): Promise<boolean> {
  let ed25519: typeof import('@noble/curves/ed25519.js').ed25519;
  try {
    ({ ed25519 } = await import('@noble/curves/ed25519.js'));
  } catch (error) {
    throw new WorkshopCryptoError(nativeFailure.reason, 'Ed25519', nativeFailure.operation, { cause: error });
  }
  try {
    for (const encoded of [input.publicKeyBytes, input.signatureBytes.subarray(0, 32)]) {
      let point;
      try {
        point = ed25519.Point.fromBytes(encoded, false);
      } catch {
        return false;
      }
      if (point.isSmallOrder() || !point.isTorsionFree()) return false;
    }
    return ed25519.verify(input.signatureBytes, input.protectedBytes, input.publicKeyBytes, { zip215: false });
  } catch (error) {
    throw operationFailure(error, 'Ed25519', 'verify');
  }
}

async function verifyNativeEd25519(input: Ed25519Input): Promise<boolean> {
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
