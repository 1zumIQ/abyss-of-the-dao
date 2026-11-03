import { verifyEd25519Signature } from '@daoyuan/crypto/ed25519';
import {
  deriveEd25519PublicKey,
  generateEd25519KeyPair,
  signEd25519,
} from '@daoyuan/crypto/ed25519-keys';
import { signP256, verifyP256 } from '@daoyuan/crypto/p256';
import { digestSha256 } from '@daoyuan/crypto/sha256';
import { z } from 'zod';

import type { AuthDpopKeyHandle } from './ports';

const base64UrlX = z.string().regex(/^[A-Za-z0-9_-]{43}$/u);

export const publicP256JwkSchema = z.strictObject({
  crv: z.literal('P-256'),
  kty: z.literal('EC'),
  x: base64UrlX,
  y: base64UrlX,
});

export const publicEd25519JwkSchema = z.strictObject({
  crv: z.literal('Ed25519'),
  kty: z.literal('OKP'),
  x: base64UrlX,
});

export type PublicDpopJwk =
  | z.infer<typeof publicP256JwkSchema>
  | z.infer<typeof publicEd25519JwkSchema>;

export function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/gu, '-')
    .replace(/\//gu, '_')
    .replace(/=+$/gu, '');
}

function base64UrlToBytes(value: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(
    atob(value.replace(/-/gu, '+').replace(/_/gu, '/')),
    (character) => character.charCodeAt(0),
  );
}

/** RFC 7638: exactly the required members, in lexicographic order. */
export async function dpopJwkThumbprint(jwk: PublicDpopJwk): Promise<string> {
  const canonical = jwk.kty === 'EC'
    ? JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x, y: jwk.y })
    : JSON.stringify({ crv: jwk.crv, kty: jwk.kty, x: jwk.x });
  return bytesToBase64Url(new Uint8Array(await digestSha256(new TextEncoder().encode(canonical))));
}

/** The fully specified RFC 9864 identifier; the server accepts no other name for this key. */
export function dpopProofAlgorithm(key: AuthDpopKeyHandle): 'ES256' | 'Ed25519' {
  return 'privateKeySeed' in key ? 'Ed25519' : 'ES256';
}

export function signWithDpopKey(key: AuthDpopKeyHandle, bytes: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return 'privateKeySeed' in key ? signEd25519(key.privateKeySeed, bytes) : signP256(key.privateKey, bytes);
}

export async function createFallbackDpopKeyMaterial(): Promise<Readonly<{
  privateKeySeed: Uint8Array<ArrayBuffer>;
  publicJwk: z.infer<typeof publicEd25519JwkSchema>;
}>> {
  const { privateKey, publicKey } = await generateEd25519KeyPair();
  return {
    privateKeySeed: privateKey,
    publicJwk: publicEd25519JwkSchema.parse({ crv: 'Ed25519', kty: 'OKP', x: bytesToBase64Url(publicKey) }),
  };
}

const PAIRING_CHALLENGE = new TextEncoder().encode('daoyuan-dpop-persistent-key:v2');

/**
 * Proves the stored private key belongs to the stored public key. A crypto failure rejects instead
 * of returning false, because it says nothing about the credential and must not erase it.
 */
export async function verifyFallbackDpopKeyPairing(
  privateKeySeed: Uint8Array,
  publicJwk: z.infer<typeof publicEd25519JwkSchema>,
): Promise<boolean> {
  const publicKeyBytes = base64UrlToBytes(publicJwk.x);
  if (bytesToBase64Url(await deriveEd25519PublicKey(privateKeySeed)) !== publicJwk.x) return false;
  return verifyEd25519Signature({
    publicKeyBytes,
    signatureBytes: await signEd25519(privateKeySeed, PAIRING_CHALLENGE),
    protectedBytes: PAIRING_CHALLENGE,
  });
}

export async function verifyNativeDpopKeyPairing(
  privateKey: CryptoKey,
  publicJwk: z.infer<typeof publicP256JwkSchema>,
): Promise<boolean> {
  const signature = await signP256(privateKey, PAIRING_CHALLENGE);
  return signature.byteLength === 64 && verifyP256(publicJwk, signature, PAIRING_CHALLENGE);
}
