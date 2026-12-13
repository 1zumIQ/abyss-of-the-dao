import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { WorkshopImageError } from '@daoyuan/domain/assets';
import { runPromise } from '@daoyuan/effect-kit/run';

import {
  boundedBytes,
  classifyCloudflareImagesFailure,
  inspectWebpChunks,
  isAnimatedPng,
} from './image-primitives';

const encoder = new TextEncoder();

function u32(value: number, littleEndian: boolean): Uint8Array {
  const bytes = new Uint8Array(4);
  new DataView(bytes.buffer).setUint32(0, value, littleEndian);
  return bytes;
}

function concat(parts: readonly Uint8Array[]): Uint8Array {
  const result = new Uint8Array(parts.reduce((total, part) => total + part.byteLength, 0));
  let offset = 0;
  for (const part of parts) {
    result.set(part, offset);
    offset += part.byteLength;
  }
  return result;
}

/** Places `bytes` at a random offset inside a larger buffer, as a view a provider may hand back. */
const placedArb = (bytes: Uint8Array) => fc.nat(7).map((offset) => {
  const buffer = new Uint8Array(offset + bytes.byteLength + 3).fill(0xa5);
  buffer.set(bytes, offset);
  return buffer.subarray(offset, offset + bytes.byteLength);
});

type WebpChunk = Readonly<{ kind: string; data: Uint8Array }>;
const webpChunkArb: fc.Arbitrary<WebpChunk> = fc.record({
  kind: fc.constantFrom('VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'EXIF', 'ICCP', 'XMP ', 'abcd'),
  data: fc.uint8Array({ maxLength: 21 }),
});

function webpContainer(chunks: readonly WebpChunk[]): Uint8Array {
  const body = concat(chunks.flatMap(({ kind, data }) => [
    encoder.encode(kind),
    u32(data.byteLength, true),
    data,
    new Uint8Array(data.byteLength % 2),
  ]));
  return concat([encoder.encode('RIFF'), u32(body.byteLength + 4, true), encoder.encode('WEBP'), body]);
}

function isImageError(error: unknown, code: string): boolean {
  return error instanceof WorkshopImageError && error.code === code;
}

describe('WebP chunk inspection', () => {
  it('reports animation and metadata exactly when a chunk carries them, for odd and even chunk sizes at any buffer offset', () => {
    fc.assert(
      fc.property(
        fc.array(webpChunkArb, { maxLength: 6 }).chain((chunks) => fc.tuple(fc.constant(chunks), placedArb(webpContainer(chunks)))),
        fc.boolean(),
        ([chunks, bytes], requireExactContainer) => {
          const expected = {
            animated: chunks.some(({ kind, data }) => (
              kind === 'ANIM' || kind === 'ANMF' || (kind === 'VP8X' && data.byteLength > 0 && (data[0]! & 0x02) !== 0)
            )),
            metadata: chunks.some(({ kind }) => kind === 'EXIF' || kind === 'ICCP' || kind === 'XMP '),
          };

          expect(inspectWebpChunks(bytes, { requireExactContainer })).toEqual(expected);
        },
      ),
      { numRuns: 300, seed: 20261221 },
    );
  });

  it('refuses a container cut short inside it with a decode failure when the exact container is required', () => {
    fc.assert(
      fc.property(
        fc.array(webpChunkArb, { minLength: 1, maxLength: 5 }),
        fc.nat(),
        (chunks, cut) => {
          const whole = webpContainer(chunks);
          const length = cut % whole.byteLength;

          expect(() => inspectWebpChunks(whole.subarray(0, length), { requireExactContainer: true }))
            .toThrow(expect.objectContaining({ name: 'WorkshopImageError', code: 'SOURCE_DECODE_FAILED' }));
        },
      ),
      { numRuns: 200, seed: 20261222 },
    );
  });

  it('answers any byte sequence with a result or a decode failure, never another error', () => {
    fc.assert(
      fc.property(
        fc.uint8Array({ maxLength: 64 }).chain(placedArb),
        fc.boolean(),
        (bytes, requireExactContainer) => {
          try {
            inspectWebpChunks(bytes, { requireExactContainer });
          } catch (error) {
            expect(isImageError(error, 'SOURCE_DECODE_FAILED'), String(error)).toBe(true);
          }
        },
      ),
      { numRuns: 300, seed: 20261223 },
    );
  });
});

describe('animated PNG detection', () => {
  const pngChunkArb = fc.record({
    kind: fc.constantFrom('IHDR', 'PLTE', 'IDAT', 'IEND', 'acTL', 'fcTL', 'fdAT', 'tEXt'),
    data: fc.uint8Array({ maxLength: 16 }),
  });

  it('finds an acTL chunk by walking chunk headers, not by scanning payload bytes', () => {
    fc.assert(
      fc.property(
        fc.array(pngChunkArb, { maxLength: 6 }),
        fc.boolean(),
        (chunks, decoyInPayload) => {
          const parts = chunks.map(({ kind, data }) => concat([
            u32(data.byteLength + (decoyInPayload ? 4 : 0), false),
            encoder.encode(kind),
            data,
            decoyInPayload ? encoder.encode('acTL') : new Uint8Array(),
            new Uint8Array(4),
          ]));
          const png = concat([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), ...parts]);

          expect(isAnimatedPng(png)).toBe(chunks.some(({ kind }) => kind === 'acTL'));
        },
      ),
      { numRuns: 200, seed: 20261224 },
    );
  });

  it('answers any byte sequence at any buffer offset without throwing', () => {
    fc.assert(
      fc.property(fc.uint8Array({ maxLength: 64 }).chain(placedArb), (bytes) => {
        expect(typeof isAnimatedPng(bytes)).toBe('boolean');
      }),
      { numRuns: 200, seed: 20261225 },
    );
  });
});

describe('bounded provider output reads', () => {
  it('returns the exact concatenation when it fits and a size failure otherwise, whatever the chunking', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.array(fc.uint8Array({ maxLength: 12 }), { maxLength: 8 }),
        fc.integer({ min: -3, max: 3 }),
        async (chunks, slack) => {
          const whole = concat(chunks);
          const maximumSize = Math.max(0, whole.byteLength + slack);
          const stream = new ReadableStream<Uint8Array>({
            start(controller) {
              for (const chunk of chunks) controller.enqueue(chunk);
              controller.close();
            },
          });

          const read = runPromise(boundedBytes(stream, maximumSize, 'main_output_validation'));

          if (whole.byteLength > maximumSize) {
            await expect(read).rejects.toMatchObject({
              name: 'WorkshopImageError',
              code: 'NORMALIZED_SIZE_EXCEEDED',
              phase: 'main_output_validation',
            });
          } else {
            expect(await read).toEqual(whole);
          }
        },
      ),
      { numRuns: 200, seed: 20261226 },
    );
  });
});

describe('interrupted provider output reads', () => {
  it('cancels the unread source before releasing it', async () => {
    let markPulled = () => {};
    let markCancelled = () => {};
    const pulled = new Promise<void>((resolve) => { markPulled = resolve; });
    const cancelled = new Promise<void>((resolve) => { markCancelled = resolve; });
    let pulls = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pulls += 1;
        if (pulls === 1) {
          controller.enqueue(new Uint8Array([1, 2]));
          return;
        }
        markPulled();
        return new Promise<void>(() => undefined);
      },
      cancel() {
        markCancelled();
      },
    }, { highWaterMark: 0 });
    const abort = new AbortController();

    const read = runPromise(boundedBytes(stream, 1024), { signal: abort.signal });
    await pulled;
    abort.abort(new Error('upload stopped'));

    await expect(read).rejects.toThrow();
    await cancelled;
    expect(stream.locked).toBe(false);
  });
});

describe('Cloudflare Images failure classification', () => {
  const documented = new Map<number, readonly [string | null, string]>([
    [9412, ['invalid_image', 'provider_invalid_input']],
    [9413, ['area_limit', 'provider_input_area_limit']],
    [9422, [null, 'provider_usage_limit']],
    [9432, [null, 'provider_binding_unavailable']],
    [9424, [null, 'provider_internal_error']],
    [9516, [null, 'provider_internal_error']],
    [9517, [null, 'provider_internal_error']],
    [9518, [null, 'provider_internal_error']],
  ]);

  it('for every documented code, maps it to its own input failure and reason', () => {
    for (const [code, [inputFailure, reason]] of documented) {
      expect(classifyCloudflareImagesFailure(Object.assign(new Error('images'), { code })))
        .toEqual({ inputFailure, reason });
    }
  });

  it('classifies any other thrown value without throwing: an unknown numeric code is a rejection, anything else an exception', () => {
    const hostile = fc.constant(new Proxy({}, {
      get() {
        throw new Error('hostile accessor');
      },
    }));
    fc.assert(
      fc.property(
        fc.oneof(
          fc.integer().filter((code) => !documented.has(code)).map((code) => Object.assign(new Error('images'), { code })),
          fc.double().map((code) => ({ code })),
          fc.anything().map((code) => ({ code })),
          fc.anything(),
          hostile,
        ),
        (error) => {
          const code = typeof error === 'object' && error !== null ? safeCode(error) : undefined;
          const result = classifyCloudflareImagesFailure(error);
          if (typeof code === 'number' && documented.has(code)) {
            expect(result).toEqual({ inputFailure: documented.get(code)![0], reason: documented.get(code)![1] });
          } else {
            expect(result).toEqual({
              inputFailure: null,
              reason: typeof code === 'number' ? 'provider_rejected' : 'provider_exception',
            });
          }
        },
      ),
      { numRuns: 300, seed: 20261227 },
    );
  });
});

function safeCode(value: object): unknown {
  try {
    return Reflect.get(value, 'code');
  } catch {
    return undefined;
  }
}
