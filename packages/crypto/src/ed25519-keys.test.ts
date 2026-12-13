// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { verifyEd25519Signature } from '@daoyuan/crypto/ed25519';
import {
  deriveEd25519PublicKey,
  generateEd25519KeyPair,
  isStrictEd25519PublicKey,
  signEd25519,
  supportsEd25519KeyGeneration,
} from '@daoyuan/crypto/ed25519-keys';
import { runPromise } from '@daoyuan/effect-kit/run';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

const message = new TextEncoder().encode('DPoP proof');
const withoutSubtle = () => vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });

describe('JavaScript-managed Ed25519 keys', () => {
  it('generates, signs and verifies with secure randomness and no SubtleCrypto', async () => {
    withoutSubtle();
    expect(supportsEd25519KeyGeneration()).toBe(true);
    const { privateKey, publicKey } = await runPromise(generateEd25519KeyPair());
    expect([privateKey.byteLength, publicKey.byteLength]).toEqual([32, 32]);
    expect(await runPromise(deriveEd25519PublicKey(privateKey))).toEqual(publicKey);
    const signatureBytes = await runPromise(signEd25519(privateKey, message));
    expect(await verifyEd25519Signature({ publicKeyBytes: publicKey, signatureBytes, protectedBytes: message })).toBe(true);
    expect(await verifyEd25519Signature({
      publicKeyBytes: publicKey, signatureBytes, protectedBytes: new TextEncoder().encode('changed'),
    })).toBe(false);
  });

  it('interoperates with an independent native verifier', async () => {
    const { privateKey, publicKey } = await runPromise(generateEd25519KeyPair());
    const imported = await crypto.subtle.importKey('raw', publicKey, 'Ed25519', false, ['verify']);
    await expect(crypto.subtle.verify('Ed25519', imported, await runPromise(signEd25519(privateKey, message)), message))
      .resolves.toBe(true);
  });

  it('matches RFC 8032 test 1', async () => {
    const privateKey = Uint8Array.from(Buffer.from('9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', 'hex'));
    expect(Buffer.from(await runPromise(deriveEd25519PublicKey(privateKey))).toString('hex'))
      .toBe('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a');
    expect(Buffer.from(await runPromise(signEd25519(privateKey, new Uint8Array()))).toString('hex')).toBe(
      'e5564300c360ac729086e2cc806e828a84877f1eb8e5d974d873e065224901555fb8821590a33bacc61e39701cf9b46bd25bf5f0595bbe24655141438e7a100b',
    );
  });

  it('never generates a key without secure randomness', async () => {
    vi.stubGlobal('crypto', undefined);
    expect(supportsEd25519KeyGeneration()).toBe(false);
    await expect(runPromise(generateEd25519KeyPair())).rejects.toMatchObject({ algorithm: 'Ed25519', operation: 'generate-key' });
  });

  it('accepts only canonical prime-order public keys', async () => {
    const { publicKey } = await runPromise(generateEd25519KeyPair());
    expect(await runPromise(isStrictEd25519PublicKey(publicKey))).toBe(true);
    const identity = new Uint8Array(32);
    identity[0] = 1;
    expect(await runPromise(isStrictEd25519PublicKey(identity))).toBe(false);
    expect(await runPromise(isStrictEd25519PublicKey(new Uint8Array(31)))).toBe(false);
    expect(await runPromise(isStrictEd25519PublicKey(new Uint8Array(32).fill(255)))).toBe(false);
  });

  it('checks the current bytes when a caller reuses a public key buffer', async () => {
    const { publicKey } = await runPromise(generateEd25519KeyPair());
    const saved = publicKey.slice();
    expect(await runPromise(isStrictEd25519PublicKey(publicKey))).toBe(true);
    publicKey.fill(0);
    expect(await runPromise(isStrictEd25519PublicKey(publicKey))).toBe(false);
    publicKey.set(saved);
    expect(await runPromise(isStrictEd25519PublicKey(publicKey))).toBe(true);
  });

  it('keeps a fallback load failure distinct from a rejected key', async () => {
    vi.resetModules();
    const cause = new Error('chunk unavailable');
    vi.doMock('@noble/curves/ed25519.js', () => { throw cause; });
    try {
      const isolated = await import('@daoyuan/crypto/ed25519-keys');
      await expect(runPromise(isolated.isStrictEd25519PublicKey(new Uint8Array(32)))).rejects.toMatchObject({
        reason: 'CRYPTO_UNAVAILABLE', algorithm: 'Ed25519', operation: 'import-key',
      });
      await expect(runPromise(isolated.signEd25519(new Uint8Array(32), message))).rejects.toMatchObject({
        reason: 'CRYPTO_UNAVAILABLE', operation: 'sign',
      });
    } finally {
      vi.doUnmock('@noble/curves/ed25519.js');
    }
  });
});
