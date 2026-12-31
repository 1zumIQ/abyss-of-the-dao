import * as Effect from 'effect/Effect';

import { publicEd25519JwkSchema, type PublicEd25519Jwk, type PublicP256Jwk } from '@daoyuan/auth/contracts';
import { verifyEd25519Signature } from '@daoyuan/crypto/ed25519';
import {
  deriveEd25519PublicKey,
  generateEd25519KeyPair,
  signEd25519,
} from '@daoyuan/crypto/ed25519-keys';
import { signP256, verifyP256 } from '@daoyuan/crypto/p256';
import { CryptoOperationError } from '@daoyuan/crypto/errors';
import { digestSha256 } from '@daoyuan/crypto/sha256';
import { portStep } from '@daoyuan/effect-kit/ports';
import { encodeBase64Url } from '@daoyuan/schema/base64';

import type { AuthDpopKeyHandle } from './ports';

const UTF8_ENCODER = new TextEncoder();

/**
 * A failed key operation as its report may carry it: the reason, algorithm and
 * operation, without the browser exception behind them, whose text this code
 * does not control. Any other error is a bug and stays as raised.
 */
export function reportableKeyFailure(error: unknown): unknown {
  return error instanceof CryptoOperationError
    ? new CryptoOperationError(error.reason, error.algorithm, error.operation)
    : error;
}

/** RFC 7638: exactly the required members, in lexicographic order. */
export const dpopJwkThumbprint = Effect.fn('auth.dpop.jwk-thumbprint')(function* (
  jwk: PublicP256Jwk | PublicEd25519Jwk,
): Effect.fn.Return<string, unknown> {
  const canonical = jwk.kty === 'EC'
    ? JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y })
    : JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x });
  const digest = yield* portStep(() => digestSha256(UTF8_ENCODER.encode(canonical)));
  return encodeBase64Url(new Uint8Array(digest));
});

/** The fully specified RFC 9864 identifier; the server accepts no other name for this key. */
export function dpopProofAlgorithm(key: AuthDpopKeyHandle): 'ES256' | 'Ed25519' {
  return 'privateKeySeed' in key ? 'Ed25519' : 'ES256';
}

export function signWithDpopKey(
  key: AuthDpopKeyHandle,
  bytes: Uint8Array,
): Effect.Effect<Uint8Array<ArrayBuffer>, CryptoOperationError> {
  return 'privateKeySeed' in key ? signEd25519(key.privateKeySeed, bytes) : signP256(key.privateKey, bytes);
}

export const createFallbackDpopKeyMaterial = Effect.fn('auth.dpop.create-fallback-key-material')(function* (): Effect.fn.Return<Readonly<{
  privateKeySeed: Uint8Array<ArrayBuffer>;
  publicJwk: PublicEd25519Jwk;
}>, CryptoOperationError> {
  const { privateKey, publicKey } = yield* generateEd25519KeyPair();
  return {
    privateKeySeed: privateKey,
    publicJwk: publicEd25519JwkSchema.parse({ crv: 'Ed25519', kty: 'OKP', x: encodeBase64Url(publicKey) }),
  };
});

const PAIRING_CHALLENGE = UTF8_ENCODER.encode('daoyuan-dpop-persistent-key:v2');

/**
 * Proves the stored private key belongs to the stored public key. A crypto failure fails instead
 * of returning false, because it says nothing about the credential and must not erase it.
 */
export const verifyFallbackDpopKeyPairing = Effect.fn('auth.dpop.verify-fallback-key-pairing')(function* (
  privateKeySeed: Uint8Array,
  publicJwk: PublicEd25519Jwk,
): Effect.fn.Return<boolean, unknown> {
  // The stored key is the derived key exactly when their canonical encodings match.
  const publicKeyBytes = yield* deriveEd25519PublicKey(privateKeySeed);
  if (encodeBase64Url(publicKeyBytes) !== publicJwk.x) return false;
  const signatureBytes = yield* signEd25519(privateKeySeed, PAIRING_CHALLENGE);
  return yield* portStep(() => verifyEd25519Signature({
    publicKeyBytes,
    signatureBytes,
    protectedBytes: PAIRING_CHALLENGE,
  }));
});

export const verifyNativeDpopKeyPairing = Effect.fn('auth.dpop.verify-native-key-pairing')(function* (
  privateKey: CryptoKey,
  publicJwk: PublicP256Jwk,
): Effect.fn.Return<boolean, CryptoOperationError> {
  const signature = yield* signP256(privateKey, PAIRING_CHALLENGE);
  return signature.byteLength === 64 && (yield* verifyP256(publicJwk, signature, PAIRING_CHALLENGE));
});
