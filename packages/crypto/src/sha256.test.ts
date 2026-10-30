// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';

import { digestSha256, digestSha256Hex } from '@daoyuan/crypto/sha256';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

describe('SHA-256 digest', () => {
  it('computes the standard digest', async () => {
    expect(Buffer.from(await digestSha256(new TextEncoder().encode('abc'))).toString('hex'))
      .toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  });

  it.each([
    ['empty', new Uint8Array()],
    ['Unicode', new TextEncoder().encode('道渊 · 青禾🌿')],
    ['binary subarray', new Uint8Array([99, 0, 255, 128, 1, 99]).subarray(1, 5)],
  ] as const)('keeps native and fallback digests identical for %s bytes', async (_label, bytes) => {
    const expected = createHash('sha256').update(bytes).digest('hex');
    expect(await digestSha256Hex(bytes)).toBe(expected);
    const getRandomValues = crypto.getRandomValues.bind(crypto);
    for (const api of [undefined, { getRandomValues }, { subtle: {} }]) {
      vi.stubGlobal('crypto', api);
      const digest = await digestSha256(bytes);
      expect(digest).toBeInstanceOf(ArrayBuffer);
      expect(digest.byteLength).toBe(32);
      expect(await digestSha256Hex(bytes)).toBe(expected);
    }
  });

  it.each([
    [new Error('private device error'), 'CRYPTO_OPERATION_FAILED'],
    [new DOMException('private engine detail', 'NotSupportedError'), 'CRYPTO_ALGORITHM_UNSUPPORTED'],
  ] as const)('does not mask an available native digest failure: %s', async (cause, reason) => {
    vi.spyOn(crypto.subtle, 'digest').mockRejectedValueOnce(cause);
    await expect(digestSha256(new Uint8Array())).rejects.toMatchObject({
      reason, algorithm: 'SHA-256', operation: 'digest', cause,
    });
  });
});
