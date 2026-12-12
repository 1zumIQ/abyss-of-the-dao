import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  assertWorkshopWebpContainer,
  isAuthenticWorkshopWebpProfileError,
  stripWorkshopWebpMetadata,
} from './webp-profile';

type Chunk = Readonly<{ fourCC: string; payload: readonly number[] }>;

const EXIF_FLAG = 0x08;
const XMP_FLAG = 0x04;

/** A RIFF container of the given chunks, each padded to an even length per the RIFF rules. */
function container(chunks: readonly Chunk[]): Uint8Array {
  const body = chunks.flatMap(({ fourCC, payload }) => [
    ...Array.from(fourCC, (character) => character.charCodeAt(0)),
    ...uint32(payload.length),
    ...payload,
    ...(payload.length % 2 === 1 ? [0] : []),
  ]);
  return Uint8Array.from([
    ...Array.from('RIFF', (character) => character.charCodeAt(0)),
    ...uint32(4 + body.length),
    ...Array.from('WEBP', (character) => character.charCodeAt(0)),
    ...body,
  ]);
}

function uint32(value: number): number[] {
  return [value & 0xff, (value >>> 8) & 0xff, (value >>> 16) & 0xff, value >>> 24];
}

/** Reads the chunk list back with an independent walk over the RIFF layout. */
function chunksOf(bytes: Uint8Array): Chunk[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const chunks: Chunk[] = [];
  for (let offset = 12; offset < bytes.byteLength;) {
    const length = view.getUint32(offset + 4, true);
    chunks.push({
      fourCC: String.fromCharCode(...bytes.subarray(offset, offset + 4)),
      payload: [...bytes.subarray(offset + 8, offset + 8 + length)],
    });
    offset += 8 + length + (length % 2);
  }
  return chunks;
}

const payloadArb = fc.array(fc.integer({ min: 0, max: 255 }), { maxLength: 9 });
const chunkArb: fc.Arbitrary<Chunk> = fc.oneof(
  fc.tuple(fc.integer({ min: 0, max: 255 }), payloadArb)
    .map(([flags, rest]) => ({ fourCC: 'VP8X', payload: [flags, ...rest] })),
  fc.tuple(fc.constantFrom('VP8L', 'VP8 ', 'EXIF', 'XMP ', 'ICCP', 'ALPH', 'ANIM', 'ANMF', 'abcd'), payloadArb)
    .map(([fourCC, payload]) => ({ fourCC, payload })),
);
const wellFormedArb = fc.array(chunkArb, { maxLength: 6 }).map((chunks) => ({ chunks, bytes: container(chunks) }));

function violationOf(bytes: Uint8Array, lossless: boolean): string | null {
  try {
    assertWorkshopWebpContainer(bytes, { lossless });
    return null;
  } catch (error) {
    expect(isAuthenticWorkshopWebpProfileError(error)).toBe(true);
    return (error as { violation: string }).violation;
  }
}

describe('Workshop WebP metadata stripping', () => {
  it('removes exactly the EXIF and XMP chunks and their VP8X flags, copying every other chunk unchanged', () => {
    fc.assert(
      fc.property(wellFormedArb, ({ chunks, bytes }) => {
        const stripped = stripWorkshopWebpMetadata(bytes);
        const removable = chunks.some(({ fourCC }) => fourCC === 'EXIF' || fourCC === 'XMP ');
        if (!removable) {
          // Nothing to remove: the input is returned as it is, flags included.
          expect(stripped).toBe(bytes);
          return;
        }
        const expected = chunks
          .filter(({ fourCC }) => fourCC !== 'EXIF' && fourCC !== 'XMP ')
          .map((chunk) => (chunk.fourCC === 'VP8X'
            ? { ...chunk, payload: [chunk.payload[0]! & ~(EXIF_FLAG | XMP_FLAG), ...chunk.payload.slice(1)] }
            : chunk));

        expect(chunksOf(stripped)).toEqual(expected);
        // A well-formed input stays a well-formed container, idempotently.
        expect(['container_length', 'chunk_boundary']).not.toContain(violationOf(stripped, false));
        expect(stripWorkshopWebpMetadata(stripped)).toEqual(stripped);
        if (!chunks.some(({ fourCC }) => fourCC === 'ICCP')) {
          expect(violationOf(stripped, false)).not.toBe('metadata');
        }
      }),
      { numRuns: 300, seed: 20261224 },
    );
  });

  it('returns malformed containers unchanged and reports them as profile violations', () => {
    fc.assert(
      fc.property(wellFormedArb, fc.nat(), fc.integer({ min: 0, max: 255 }), ({ bytes }, at, byte) => {
        const corrupted = Uint8Array.from(bytes);
        corrupted[at % corrupted.length] = byte;
        const truncated = bytes.subarray(0, at % bytes.length);
        for (const input of [corrupted, truncated, Uint8Array.from([...bytes, byte])]) {
          const stripped = stripWorkshopWebpMetadata(input);
          if (stripped !== input) {
            // Only a container that still parses may be rewritten, and then like any other.
            expect(['container_length', 'chunk_boundary']).not.toContain(violationOf(input, false));
          }
          // Any byte sequence is judged by a profile error, never a RangeError or crash.
          violationOf(input, true);
          violationOf(stripped, true);
        }
      }),
      { numRuns: 300, seed: 20261225 },
    );
  });
});
