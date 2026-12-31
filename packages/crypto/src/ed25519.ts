import {
  CryptoOperationError,
  exceptionName,
  operationFailure,
} from '@daoyuan/crypto/errors';
import { nativeBufferInput, requireNativeSubtle } from '@daoyuan/crypto/native';

import { isPrimeOrderPoint } from './prime-order';

type Ed25519Input = Readonly<{
  publicKeyBytes: Uint8Array;
  signatureBytes: Uint8Array;
  protectedBytes: Uint8Array;
}>;

export async function verifyEd25519Signature(input: Ed25519Input): Promise<boolean> {
  if (input.publicKeyBytes.byteLength !== 32 || input.signatureBytes.byteLength !== 64) return false;
  try {
    return await verifyNativeEd25519(input);
  } catch (error) {
    // Only a missing SubtleCrypto or a rejected algorithm selects the fallback; native
    // execution faults keep their classification.
    if (error instanceof CryptoOperationError && error.reason !== 'CRYPTO_OPERATION_FAILED') {
      return verifyFallbackEd25519(input, error);
    }
    throw error;
  }
}

// Android WebView before Chrome 137 lacks WebCrypto Ed25519, and HTTP Tavern hosts lack
// SubtleCrypto. The fallback loads on demand and accepts a subset of what WebCrypto accepts:
// RFC 8032 strict decoding (canonical y < p, S < L, no small-order A), plus prime-order A and R
// so the library's cofactored equation agrees with the specification's cofactorless one.
async function verifyFallbackEd25519(input: Ed25519Input, nativeFailure: CryptoOperationError): Promise<boolean> {
  let ed25519: typeof import('@noble/curves/ed25519.js').ed25519;
  try {
    ({ ed25519 } = await import('@noble/curves/ed25519.js'));
  } catch (error) {
    throw new CryptoOperationError(nativeFailure.reason, 'Ed25519', nativeFailure.operation, { cause: error });
  }
  try {
    const points = [input.publicKeyBytes, input.signatureBytes.subarray(0, 32)];
    if (!points.every((encoded) => isPrimeOrderPoint(ed25519, encoded))) return false;
    return ed25519.verify(input.signatureBytes, input.protectedBytes, input.publicKeyBytes, { zip215: false });
  } catch (error) {
    throw operationFailure(error, 'Ed25519', 'verify');
  }
}

async function verifyNativeEd25519(input: Ed25519Input): Promise<boolean> {
  let key: CryptoKey;
  try {
    key = await requireNativeSubtle('importKey', 'Ed25519', 'import-key').importKey(
      'raw', nativeBufferInput(input.publicKeyBytes), 'Ed25519', false, ['verify'],
    );
  } catch (error) {
    // DataError identifies rejected key bytes; other failures did not establish invalidity.
    if (exceptionName(error) === 'DataError') return false;
    throw operationFailure(error, 'Ed25519', 'import-key');
  }
  try {
    return await requireNativeSubtle('verify', 'Ed25519', 'verify').verify(
      'Ed25519', key,
      nativeBufferInput(input.signatureBytes),
      nativeBufferInput(input.protectedBytes),
    );
  } catch (error) {
    throw operationFailure(error, 'Ed25519', 'verify');
  }
}
