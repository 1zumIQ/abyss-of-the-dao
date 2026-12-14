import { createHash } from 'node:crypto';

import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { PublicationObjectStorageError, verifyPublicationObjectStream } from './object-storage';
import { runPromise } from '@daoyuan/effect-kit/run';

const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

/** What the read returns relative to the recorded object. */
type Readback =
  | Readonly<{ kind: 'same' }>
  | Readonly<{ kind: 'flipped'; at: number }>
  | Readonly<{ kind: 'truncated'; by: number }>
  | Readonly<{ kind: 'extended'; extra: Uint8Array }>;

const readbackArb: fc.Arbitrary<Readback> = fc.oneof(
  fc.constant({ kind: 'same' } as const),
  fc.record({ kind: fc.constant('flipped' as const), at: fc.nat() }),
  fc.record({ kind: fc.constant('truncated' as const), by: fc.integer({ min: 1, max: 8 }) }),
  fc.record({ kind: fc.constant('extended' as const), extra: fc.uint8Array({ minLength: 1, maxLength: 8 }) }),
);

function readBytes(object: Uint8Array, readback: Readback): Uint8Array {
  switch (readback.kind) {
    case 'same': return object.slice();
    case 'flipped': {
      if (object.length === 0) return Uint8Array.of(0);
      const copy = object.slice();
      copy[readback.at % copy.length]! ^= 0xff;
      return copy;
    }
    case 'truncated': return object.slice(0, Math.max(0, object.length - readback.by));
    case 'extended': return Uint8Array.from([...object, ...readback.extra]);
  }
}

/** Splits bytes at the given cut points. */
function chunksOf(bytes: Uint8Array, cuts: readonly number[]): Uint8Array[] {
  const points = [...new Set(cuts.map((cut) => cut % (bytes.length + 1)))].sort((left, right) => left - right);
  const chunks: Uint8Array[] = [];
  let start = 0;
  for (const point of [...points, bytes.length]) {
    chunks.push(bytes.slice(start, point));
    start = point;
  }
  return chunks;
}

describe('publication object readback verification', () => {
  it('fails integrity only on a read that proves other bytes or another length, and keeps an interrupted read retryable', async () => {
    await fc.assert(
      fc.asyncProperty(
        fc.uint8Array({ maxLength: 48 }),
        readbackArb,
        fc.array(fc.nat(), { maxLength: 4 }),
        fc.option(fc.nat(), { nil: undefined }),
        async (object, readback, cuts, interruptAfter) => {
          const bytes = readBytes(object, readback);
          const chunks = chunksOf(bytes, cuts);
          const interruptAt = interruptAfter === undefined ? undefined : interruptAfter % (chunks.length + 1);
          const transport = new TypeError('The body stream was interrupted');
          let served = 0;
          let cancelled = false;
          const stream = new ReadableStream<Uint8Array>({
            pull(controller) {
              if (served === interruptAt) {
                controller.error(transport);
                return;
              }
              if (served === chunks.length) {
                controller.close();
                return;
              }
              controller.enqueue(chunks[served++]!);
            },
            cancel() {
              cancelled = true;
            },
          });

          const outcome = await runPromise(verifyPublicationObjectStream(stream, {
            sha256: sha256(object),
            byteLength: object.length,
          })).then(() => null, (error: unknown) => error);

          const readBeforeInterruption = chunks.slice(0, interruptAt ?? chunks.length)
            .reduce((sum, chunk) => sum + chunk.byteLength, 0);
          const overrunProved = readBeforeInterruption > object.length;
          const sameBytes = bytes.length === object.length && sha256(bytes) === sha256(object);
          if (interruptAt !== undefined && !overrunProved) {
            // The transfer ended early, which proves nothing about the stored object.
            expect(outcome).toBe(transport);
          } else if (sameBytes) {
            expect(outcome).toBeNull();
          } else {
            expect(outcome).toBeInstanceOf(PublicationObjectStorageError);
            expect((outcome as PublicationObjectStorageError).code).toBe('OBJECT_IDENTITY_CONFLICT');
            // An overrun stops reading the rest of the object.
            if (served < chunks.length && interruptAt === undefined) expect(cancelled).toBe(true);
          }
        },
      ),
      { numRuns: 300, seed: 20261225 },
    );
  });
});
