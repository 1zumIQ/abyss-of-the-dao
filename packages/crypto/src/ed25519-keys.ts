import * as Effect from 'effect/Effect';
import { bytesToHex, isBytes } from '@noble/hashes/utils.js';

import { CryptoOperationError, operationFailure, type CryptoOperation } from '@daoyuan/crypto/errors';

// JavaScript-managed keys for runtimes without native key operations. The private key is ordinary
// bytes, so it never has the protection of a nonextractable CryptoKey. Callers own that tradeoff.
type Ed25519 = typeof import('@noble/curves/ed25519.js').ed25519;

/** Loads the library on demand, then runs `use` with it; a library fault is the operation's failure. */
function withEd25519<A>(
  operation: CryptoOperation,
  use: (ed25519: Ed25519) => A,
): Effect.Effect<A, CryptoOperationError> {
  return Effect.tryPromise({
    try: () => import('@noble/curves/ed25519.js'),
    catch: (error) => new CryptoOperationError('CRYPTO_UNAVAILABLE', 'Ed25519', operation, { cause: error }),
  }).pipe(Effect.flatMap(({ ed25519 }) => Effect.try({
    try: () => use(ed25519),
    catch: (error) => operationFailure(error, 'Ed25519', operation),
  })));
}

/** Key generation needs secure randomness, which nonsecure contexts still expose. */
export function supportsEd25519KeyGeneration(): boolean {
  return typeof (globalThis as Readonly<{ crypto?: Crypto }>).crypto?.getRandomValues === 'function';
}

export function generateEd25519KeyPair(): Effect.Effect<Readonly<{
  privateKey: Uint8Array<ArrayBuffer>;
  publicKey: Uint8Array<ArrayBuffer>;
}>, CryptoOperationError> {
  return withEd25519('generate-key', (ed25519) => {
    const privateKey = Uint8Array.from(ed25519.utils.randomSecretKey());
    return { privateKey, publicKey: Uint8Array.from(ed25519.getPublicKey(privateKey)) };
  });
}

export function deriveEd25519PublicKey(privateKey: Uint8Array): Effect.Effect<Uint8Array<ArrayBuffer>, CryptoOperationError> {
  return withEd25519('export-key', (ed25519) => Uint8Array.from(ed25519.getPublicKey(privateKey)));
}

export function signEd25519(
  privateKey: Uint8Array,
  bytes: Uint8Array,
): Effect.Effect<Uint8Array<ArrayBuffer>, CryptoOperationError> {
  return withEd25519('sign', (ed25519) => Uint8Array.from(ed25519.sign(bytes, privateKey)));
}

const strictPublicKeys = new Map<string, boolean>();
const MAX_CACHED_KEYS = 2048;

function isPrimeOrderKey(ed25519: Ed25519, bytes: Uint8Array): boolean {
  let point;
  try {
    point = ed25519.Point.fromBytes(bytes, false);
  } catch {
    return false;
  }
  return !point.isSmallOrder() && point.isTorsionFree();
}

/** Canonical and prime-order only; native engines disagree about small-order keys. */
export function isStrictEd25519PublicKey(publicKey: Uint8Array): Effect.Effect<boolean, CryptoOperationError> {
  return withEd25519('import-key', (ed25519) => {
    if (publicKey.byteLength !== 32 || !isBytes(publicKey)) return false;
    // Key and validate the same snapshot, including when the caller uses shared memory.
    const bytes = new Uint8Array(publicKey);
    const key = bytesToHex(bytes);
    const cached = strictPublicKeys.get(key);
    if (cached !== undefined) return cached;
    const valid = isPrimeOrderKey(ed25519, bytes);
    if (strictPublicKeys.size === MAX_CACHED_KEYS) {
      strictPublicKeys.delete(strictPublicKeys.keys().next().value!);
    }
    strictPublicKeys.set(key, valid);
    return valid;
  });
}
