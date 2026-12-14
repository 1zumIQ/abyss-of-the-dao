// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

import { generateNonextractableP256KeyPair, signP256, verifyP256 } from '@daoyuan/crypto/p256';
import { runPromise } from '@daoyuan/effect-kit/run';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const message = new TextEncoder().encode('P-256 proof');

describe('native P-256 keys', () => {
  it('signs in the JOSE encoding and verifies with the exported public key', async () => {
    const { privateKey, publicJwk } = await runPromise(generateNonextractableP256KeyPair());
    expect(privateKey.extractable).toBe(false);
    const signature = await runPromise(signP256(privateKey, message));
    expect(signature.byteLength).toBe(64);
    expect(await runPromise(verifyP256(publicJwk as JsonWebKey, signature, message))).toBe(true);
    expect(await runPromise(verifyP256(publicJwk as JsonWebKey, signature, new TextEncoder().encode('changed')))).toBe(false);
  });

  it('interoperates with an independent native verifier', async () => {
    const { privateKey, publicJwk } = await runPromise(generateNonextractableP256KeyPair());
    const publicKey = await crypto.subtle.importKey(
      'jwk', publicJwk as JsonWebKey, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['verify'],
    );
    await expect(crypto.subtle.verify(
      { name: 'ECDSA', hash: 'SHA-256' }, publicKey, await runPromise(signP256(privateKey, message)), message,
    )).resolves.toBe(true);
  });

  it('rejects a key pair that came back extractable', async () => {
    const extractable = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify'],
    );
    vi.spyOn(crypto.subtle, 'generateKey').mockResolvedValueOnce(extractable);
    await expect(runPromise(generateNonextractableP256KeyPair())).rejects.toMatchObject({
      reason: 'CRYPTO_OPERATION_FAILED', algorithm: 'P-256', operation: 'generate-key',
    });
  });

  it('has no fallback when SubtleCrypto is missing', async () => {
    const { privateKey, publicJwk } = await runPromise(generateNonextractableP256KeyPair());
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    await expect(runPromise(generateNonextractableP256KeyPair())).rejects.toMatchObject({
      reason: 'CRYPTO_UNAVAILABLE', operation: 'generate-key',
    });
    await expect(runPromise(signP256(privateKey, message))).rejects.toMatchObject({
      reason: 'CRYPTO_UNAVAILABLE', operation: 'sign',
    });
    await expect(runPromise(verifyP256(publicJwk as JsonWebKey, new Uint8Array(64), message))).rejects.toMatchObject({
      reason: 'CRYPTO_UNAVAILABLE', operation: 'import-key',
    });
  });

  it('keeps the failing step and cause of a native fault', async () => {
    const { publicJwk } = await runPromise(generateNonextractableP256KeyPair());
    const cause = new DOMException('private device error', 'OperationError');
    vi.spyOn(crypto.subtle, 'verify').mockRejectedValueOnce(cause);
    await expect(runPromise(verifyP256(publicJwk as JsonWebKey, new Uint8Array(64), message))).rejects.toMatchObject({
      reason: 'CRYPTO_OPERATION_FAILED', operation: 'verify', cause,
    });
  });
});
