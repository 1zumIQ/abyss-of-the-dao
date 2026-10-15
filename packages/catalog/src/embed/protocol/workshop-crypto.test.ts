// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';

import { digestWorkshopSha256, verifyWorkshopEd25519Signature } from './workshop-crypto';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

async function signedMessage() {
  const pair = await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify']);
  const protectedBytes = new TextEncoder().encode('Workshop verification');
  return {
    publicKeyBytes: new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey)),
    signatureBytes: new Uint8Array(await crypto.subtle.sign('Ed25519', pair.privateKey, protectedBytes)),
    protectedBytes,
  };
}

describe('Workshop Web Crypto operations', () => {
  it('accepts authentic bytes and rejects a changed signature', async () => {
    const input = await signedMessage();
    expect(await verifyWorkshopEd25519Signature(input)).toBe(true);
    const changedSignature = input.signatureBytes.slice();
    changedSignature[0] ^= 1;
    expect(await verifyWorkshopEd25519Signature({ ...input, signatureBytes: changedSignature })).toBe(false);
    expect(await verifyWorkshopEd25519Signature({ ...input, publicKeyBytes: new Uint8Array(0) })).toBe(false);
  });

  it('computes the standard SHA-256 digest', async () => {
    expect(Buffer.from(await digestWorkshopSha256(new TextEncoder().encode('abc'))).toString('hex'))
      .toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it.each([
    ['empty', new Uint8Array()],
    ['Unicode', new TextEncoder().encode('道渊 · 青禾🌿')],
    ['binary subarray', new Uint8Array([99, 0, 255, 128, 1, 99]).subarray(1, 5)],
  ] as const)('keeps native and fallback SHA-256 identical for %s bytes', async (_label, bytes) => {
    const expected = createHash('sha256').update(bytes).digest('hex');
    expect(Buffer.from(await digestWorkshopSha256(bytes)).toString('hex')).toBe(expected);
    const getRandomValues = crypto.getRandomValues.bind(crypto);
    for (const api of [undefined, { getRandomValues }, { subtle: {} }]) {
      vi.stubGlobal('crypto', api);
      expect(Buffer.from(await digestWorkshopSha256(bytes)).toString('hex')).toBe(expected);
    }
  });

  it('still fails closed on signature verification without SubtleCrypto', async () => {
    const input = await signedMessage();
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) });
    await expect(verifyWorkshopEd25519Signature(input)).rejects.toMatchObject({
      reason: 'CRYPTO_UNAVAILABLE', algorithm: 'Ed25519', operation: 'import-key',
    });
  });

  it.each(['importKey', 'verify'] as const)('preserves unsupported Ed25519 at %s', async (method) => {
    const input = await signedMessage();
    const cause = new DOMException('private engine detail', 'NotSupportedError');
    vi.spyOn(crypto.subtle, method).mockRejectedValueOnce(cause);
    await expect(verifyWorkshopEd25519Signature(input)).rejects.toMatchObject({
      reason: 'CRYPTO_ALGORITHM_UNSUPPORTED', algorithm: 'Ed25519',
      operation: method === 'importKey' ? 'import-key' : 'verify', cause,
    });
  });

  it('keeps an invalid imported key distinct from a crypto execution fault', async () => {
    const input = await signedMessage();
    vi.spyOn(crypto.subtle, 'importKey').mockRejectedValueOnce(new DOMException('invalid key', 'DataError'));
    expect(await verifyWorkshopEd25519Signature(input)).toBe(false);
    const cause = new DOMException('private device error', 'OperationError');
    vi.spyOn(crypto.subtle, 'verify').mockRejectedValueOnce(cause);
    await expect(verifyWorkshopEd25519Signature(input)).rejects.toMatchObject({
      reason: 'CRYPTO_OPERATION_FAILED', algorithm: 'Ed25519', operation: 'verify', cause,
    });
  });

  it.each([
    [new Error('private device error'), 'CRYPTO_OPERATION_FAILED'],
    [new DOMException('private engine detail', 'NotSupportedError'), 'CRYPTO_ALGORITHM_UNSUPPORTED'],
  ] as const)('does not mask an available native digest failure: %s', async (cause, reason) => {
    vi.spyOn(crypto.subtle, 'digest').mockRejectedValueOnce(cause);
    await expect(digestWorkshopSha256(new Uint8Array())).rejects.toMatchObject({
      reason, algorithm: 'SHA-256', operation: 'digest', cause,
    });
  });
});
