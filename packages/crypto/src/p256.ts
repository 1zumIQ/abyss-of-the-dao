import * as Effect from 'effect/Effect';

import { CryptoOperationError, operationFailure, type CryptoOperation } from '@daoyuan/crypto/errors';
import { nativeBufferInput, nativeSubtle, type NativeSubtleMethod } from '@daoyuan/crypto/native';

// Native only: a P-256 private key is held as a nonextractable CryptoKey, which no JavaScript
// implementation can reproduce, so these operations have no fallback.
const KEY_ALGORITHM = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGNATURE_ALGORITHM = { name: 'ECDSA', hash: 'SHA-256' } as const;

function requireSubtle(method: NativeSubtleMethod, operation: CryptoOperation): SubtleCrypto {
  const subtle = nativeSubtle(method);
  if (!subtle) throw new CryptoOperationError('CRYPTO_UNAVAILABLE', 'P-256', operation);
  return subtle;
}

/** One SubtleCrypto call; a missing method or its fault is the operation's classified failure. */
function subtleStep<A>(
  method: NativeSubtleMethod,
  operation: CryptoOperation,
  call: (subtle: SubtleCrypto) => PromiseLike<A>,
): Effect.Effect<A, CryptoOperationError> {
  return Effect.tryPromise({
    try: () => call(requireSubtle(method, operation)),
    catch: (error) => operationFailure(error, 'P-256', operation),
  });
}

/** The exported public JWK is untrusted until its owner has decoded it. */
export function generateNonextractableP256KeyPair(): Effect.Effect<Readonly<{
  privateKey: CryptoKey;
  publicJwk: unknown;
}>, CryptoOperationError> {
  return Effect.gen(function* () {
    const generated = yield* subtleStep('generateKey', 'generate-key', (subtle) => subtle.generateKey(
      KEY_ALGORITHM, false, ['sign', 'verify'],
    ));
    if (generated.privateKey.extractable) {
      return yield* Effect.fail(new CryptoOperationError('CRYPTO_OPERATION_FAILED', 'P-256', 'generate-key'));
    }
    const publicJwk: unknown = yield* subtleStep(
      'exportKey', 'export-key', (subtle) => subtle.exportKey('jwk', generated.publicKey),
    );
    return { privateKey: generated.privateKey, publicJwk };
  });
}

/** Returns the fixed-width r || s form, the encoding that JOSE ES256 signs with. */
export function signP256(privateKey: CryptoKey, bytes: Uint8Array): Effect.Effect<Uint8Array<ArrayBuffer>, CryptoOperationError> {
  return subtleStep('sign', 'sign', (subtle) => subtle.sign(
    SIGNATURE_ALGORITHM, privateKey, nativeBufferInput(bytes),
  )).pipe(Effect.map((signature) => new Uint8Array(signature)));
}

export function verifyP256(
  publicJwk: JsonWebKey,
  signature: Uint8Array,
  bytes: Uint8Array,
): Effect.Effect<boolean, CryptoOperationError> {
  return Effect.gen(function* () {
    const publicKey = yield* subtleStep('importKey', 'import-key', (subtle) => subtle.importKey(
      'jwk', publicJwk, KEY_ALGORITHM, false, ['verify'],
    ));
    return yield* subtleStep('verify', 'verify', (subtle) => subtle.verify(
      SIGNATURE_ALGORITHM,
      publicKey,
      nativeBufferInput(signature),
      nativeBufferInput(bytes),
    ));
  });
}
