// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';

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
    input.signatureBytes[0] ^= 1;
    expect(await verifyWorkshopEd25519Signature(input)).toBe(false);
    expect(await verifyWorkshopEd25519Signature({ ...input, publicKeyBytes: new Uint8Array(0) })).toBe(false);
  });

  it('computes the standard SHA-256 digest', async () => {
    expect(Buffer.from(await digestWorkshopSha256(new TextEncoder().encode('abc'))).toString('hex'))
      .toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it.each([undefined, {}])('distinguishes missing crypto APIs from content failure', async (api) => {
    vi.stubGlobal('crypto', api);
    await expect(digestWorkshopSha256(new Uint8Array())).rejects.toMatchObject({
      reason: 'CRYPTO_UNAVAILABLE', algorithm: 'SHA-256', operation: 'digest',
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

  it('does not report failed hashing as mismatched content', async () => {
    const cause = new Error('private device error');
    vi.spyOn(crypto.subtle, 'digest').mockRejectedValueOnce(cause);
    await expect(digestWorkshopSha256(new Uint8Array())).rejects.toMatchObject({
      reason: 'CRYPTO_OPERATION_FAILED', algorithm: 'SHA-256', operation: 'digest', cause,
    });
  });
});
