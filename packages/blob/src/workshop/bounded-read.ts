import 'server-only';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';

import type { WorkshopBlobRead } from './port';

export class WorkshopBlobReadLimitError extends Error {
  readonly code = 'WORKSHOP_BLOB_READ_LIMIT_EXCEEDED';

  constructor(
    readonly maximumSizeInBytes: number,
    readonly declaredSizeInBytes: number,
    readonly bytesRead: number,
    options?: ErrorOptions,
  ) {
    super('Workshop Blob exceeds the permitted read size', options);
    this.name = 'WorkshopBlobReadLimitError';
  }
}

export class WorkshopBlobReadIntegrityError extends Error {
  readonly code = 'WORKSHOP_BLOB_READ_SIZE_MISMATCH';

  constructor(readonly declaredSizeInBytes?: number, readonly bytesRead?: number, options?: ErrorOptions) {
    super('Workshop Blob size does not match its metadata', options);
    this.name = 'WorkshopBlobReadIntegrityError';
  }
}

/**
 * Starts provider cleanup for a read the caller already failed. The caller's
 * limit or integrity failure is the outcome; a cancel that rejects (a stream
 * already errored or released) has nothing to add to it.
 */
function cancelAbandonedRead(cancel: () => Promise<void>): void {
  // The read already failed with its own error; a failed cleanup cancel changes nothing for the caller.
  fork(Effect.ignore(portStep(cancel)));
}

function assertMaximumSize(maximumSizeInBytes: number): void {
  if (!Number.isSafeInteger(maximumSizeInBytes) || maximumSizeInBytes <= 0) {
    throw new RangeError('maximumSizeInBytes must be a positive safe integer');
  }
}

/**
 * Buffers a Blob only after enforcing both declared and streamed byte limits.
 * Each chunk is copied once into one buffer of the declared size, so a read
 * never holds more than that size plus the chunk in hand; a stream that runs
 * past it fails at the chunk that does.
 * Cancellation is provider cleanup: it is started eagerly but never awaited,
 * so a stalled cancel algorithm cannot delay the caller's limit failure.
 */
export function readWorkshopBlobWithinLimit(
  blob: WorkshopBlobRead,
  maximumSizeInBytes: number,
): Promise<Buffer> {
  return runPromise(readWithinLimit(blob, maximumSizeInBytes).pipe(Effect.catchDefect(Effect.fail)));
}

const readWithinLimit = Effect.fn('blob.read-within-limit')(function* (
  blob: WorkshopBlobRead,
  maximumSizeInBytes: number,
): Effect.fn.Return<Buffer, unknown> {
  assertMaximumSize(maximumSizeInBytes);
  const declaredSize = blob.metadata.size;
  if (declaredSize > maximumSizeInBytes) {
    cancelAbandonedRead(() => blob.stream.cancel());
    return yield* Effect.fail(new WorkshopBlobReadLimitError(maximumSizeInBytes, declaredSize, 0));
  }
  if (!Number.isSafeInteger(declaredSize) || declaredSize < 0) {
    cancelAbandonedRead(() => blob.stream.cancel());
    return yield* Effect.fail(new WorkshopBlobReadIntegrityError(declaredSize, 0));
  }

  const bytes = Buffer.alloc(declaredSize);
  const byteLength = yield* Effect.acquireUseRelease(
    Effect.sync(() => blob.stream.getReader()),
    (reader) => Effect.gen(function* () {
      let read = 0;
      for (;;) {
        const { done, value } = yield* portStep(() => reader.read());
        if (done) return read;
        const nextByteLength = read + value.byteLength;
        if (nextByteLength > maximumSizeInBytes) {
          cancelAbandonedRead(() => reader.cancel());
          return yield* Effect.fail(new WorkshopBlobReadLimitError(maximumSizeInBytes, declaredSize, nextByteLength));
        }
        if (nextByteLength > declaredSize) {
          cancelAbandonedRead(() => reader.cancel());
          return yield* Effect.fail(new WorkshopBlobReadIntegrityError(declaredSize, nextByteLength));
        }
        bytes.set(value, read);
        read = nextByteLength;
      }
    }),
    (reader) => Effect.sync(() => { reader.releaseLock(); }),
  );

  if (byteLength !== declaredSize) {
    return yield* Effect.fail(new WorkshopBlobReadIntegrityError(declaredSize, byteLength));
  }
  return bytes;
});
