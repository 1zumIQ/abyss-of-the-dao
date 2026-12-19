// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';

import { digestSha256, digestSha256Hex, digestSha256HexSync } from '@daoyuan/crypto/sha256';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

// `lib: ES2022` does not type the constructor's options argument.
const ResizableArrayBuffer = ArrayBuffer as unknown as new (
  length: number,
  options: { maxByteLength: number },
) => ArrayBuffer;

const abcSha256 = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
const binary = [99, 0, 255, 128, 1, 99];

function binaryIn(buffer: ArrayBufferLike): Uint8Array {
  const view = new Uint8Array(buffer);
  view.set(binary);
  return view;
}

const sharedBytes = binaryIn(new SharedArrayBuffer(binary.length));
const resizableBytes = binaryIn(
  new ResizableArrayBuffer(binary.length, { maxByteLength: 2 * binary.length }),
);

describe('SHA-256 digest', () => {
  it('computes the standard digest', async () => {
    expect(Buffer.from(await digestSha256(new TextEncoder().encode('abc'))).toString('hex'))
      .toBe(abcSha256);
  });

  it.each([
    ['empty', new Uint8Array()],
    ['Unicode', new TextEncoder().encode('道渊 · 青禾🌿')],
    ['binary subarray', new Uint8Array(binary).subarray(1, 5)],
    ['shared memory', sharedBytes],
    ['resizable memory', resizableBytes],
  ] as const)('keeps native and fallback digests identical for %s bytes', async (_label, bytes) => {
    const expected = createHash('sha256').update(bytes).digest('hex');
    expect(await digestSha256Hex(bytes)).toBe(expected);
    expect(digestSha256HexSync(bytes)).toBe(expected);
    const getRandomValues = crypto.getRandomValues.bind(crypto);
    for (const api of [undefined, { getRandomValues }, { subtle: {} }]) {
      vi.stubGlobal('crypto', api);
      const digest = await digestSha256(bytes);
      expect(digest).toBeInstanceOf(ArrayBuffer);
      expect(digest.byteLength).toBe(32);
      expect(await digestSha256Hex(bytes)).toBe(expected);
    }
  });

  it('hashes without holding a second copy of its input', async () => {
    const bytes = new Uint8Array(8 * 1024 * 1024).fill(7);
    const before = process.memoryUsage().arrayBuffers;
    // The call's synchronous part runs here, and a digest in flight keeps
    // any copy it made reachable until it settles.
    const digest = digestSha256Hex(bytes);
    const during = process.memoryUsage().arrayBuffers;
    await expect(digest).resolves.toBe(createHash('sha256').update(bytes).digest('hex'));
    expect(during - before).toBeLessThan(bytes.byteLength / 2);
  });

  it('hashes the bytes it was called with when the caller then reuses its buffer', async () => {
    const bytes = new TextEncoder().encode('abc');
    const digest = digestSha256Hex(bytes);
    bytes.fill(0);
    await expect(digest).resolves.toBe(abcSha256);
  });

  // Node accepts views over resizable buffers, but browsers apply WebIDL
  // BufferSource strictly and reject them, as every runtime rejects shared ones.
  it.each([
    ['shared', sharedBytes],
    ['resizable', resizableBytes],
  ] as const)('hashes %s memory where the runtime takes only plain ArrayBuffer views', async (_label, bytes) => {
    const digest = crypto.subtle.digest.bind(crypto.subtle);
    vi.spyOn(crypto.subtle, 'digest').mockImplementation((algorithm, data) => {
      const buffer = ArrayBuffer.isView(data) ? data.buffer : data;
      return buffer instanceof ArrayBuffer
        && (buffer as Readonly<{ resizable?: unknown }>).resizable !== true
        ? digest(algorithm, data)
        : Promise.reject(new TypeError('not a BufferSource'));
    });
    await expect(digestSha256Hex(bytes))
      .resolves.toBe(createHash('sha256').update(bytes).digest('hex'));
  });

  it('fails instead of hashing a detached input as empty bytes', async () => {
    const buffer = new ArrayBuffer(binary.length);
    const bytes = binaryIn(buffer);
    structuredClone(buffer, { transfer: [buffer] });
    await expect(digestSha256(bytes)).rejects.toMatchObject({
      reason: 'CRYPTO_OPERATION_FAILED', algorithm: 'SHA-256', operation: 'digest',
    });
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
