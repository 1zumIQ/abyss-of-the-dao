import { bytesToHex, isBytes } from '@noble/hashes/utils.js';

import { CryptoOperationError, operationFailure, type CryptoOperation } from '@daoyuan/crypto/errors';

// JavaScript-managed keys for runtimes without native key operations. The private key is ordinary
// bytes, so it never has the protection of a nonextractable CryptoKey. Callers own that tradeoff.
type Ed25519 = typeof import('@noble/curves/ed25519.js').ed25519;

async function loadEd25519(operation: CryptoOperation): Promise<Ed25519> {
  try {
    return (await import('@noble/curves/ed25519.js')).ed25519;
  } catch (error) {
    throw new CryptoOperationError('CRYPTO_UNAVAILABLE', 'Ed25519', operation, { cause: error });
  }
}

/** Key generation needs secure randomness, which nonsecure contexts still expose. */
export function supportsEd25519KeyGeneration(): boolean {
  return typeof (globalThis as Readonly<{ crypto?: Crypto }>).crypto?.getRandomValues === 'function';
}

export async function generateEd25519KeyPair(): Promise<Readonly<{
  privateKey: Uint8Array<ArrayBuffer>;
  publicKey: Uint8Array<ArrayBuffer>;
}>> {
  const ed25519 = await loadEd25519('generate-key');
  try {
    const privateKey = Uint8Array.from(ed25519.utils.randomSecretKey());
    return { privateKey, publicKey: Uint8Array.from(ed25519.getPublicKey(privateKey)) };
  } catch (error) {
    throw operationFailure(error, 'Ed25519', 'generate-key');
  }
}

export async function deriveEd25519PublicKey(privateKey: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const ed25519 = await loadEd25519('export-key');
  try {
    return Uint8Array.from(ed25519.getPublicKey(privateKey));
  } catch (error) {
    throw operationFailure(error, 'Ed25519', 'export-key');
  }
}

export async function signEd25519(privateKey: Uint8Array, bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  const ed25519 = await loadEd25519('sign');
  try {
    return Uint8Array.from(ed25519.sign(bytes, privateKey));
  } catch (error) {
    throw operationFailure(error, 'Ed25519', 'sign');
  }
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
export async function isStrictEd25519PublicKey(publicKey: Uint8Array): Promise<boolean> {
  const ed25519 = await loadEd25519('import-key');
  try {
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
  } catch (error) {
    throw operationFailure(error, 'Ed25519', 'import-key');
  }
}
