import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import type { WorkshopBlobRead } from './port';
import {
  readWorkshopBlobWithinLimit,
  WorkshopBlobReadIntegrityError,
  WorkshopBlobReadLimitError,
} from './bounded-read';

function blobRead(chunks: readonly Uint8Array[], declaredSize: number): WorkshopBlobRead {
  return {
    metadata: {
      pathname: 'private/object',
      url: 'https://private.example/object',
      contentType: 'application/octet-stream',
      contentDisposition: 'inline',
      cacheControl: 'private, no-store',
      etag: 'etag',
      size: declaredSize,
      uploadedAt: new Date(0),
    },
    stream: new ReadableStream({
      start(controller) {
        for (const chunk of chunks) controller.enqueue(chunk);
        controller.close();
      },
    }),
  };
}

// Chunk streams with empty chunks, and declared sizes around the streamed and permitted sizes.
const chunksArb = fc.array(fc.uint8Array({ maxLength: 12 }), { maxLength: 6 });

describe('bounded Workshop Blob reads', () => {
  it('returns the exact bytes only when the stream matches its declared size within the limit, and fails at the first offending chunk', async () => {
    await fc.assert(
      fc.asyncProperty(
        chunksArb,
        fc.integer({ min: -3, max: 3 }),
        fc.integer({ min: 1, max: 60 }),
        fc.constantFrom('offset', 'non-integer', 'unsafe'),
        async (chunks, declaredOffset, maximum, declaredKind) => {
          const streamed = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
          const declared = declaredKind === 'offset' ? streamed + declaredOffset
            : declaredKind === 'non-integer' ? streamed + 0.5 : Number.MAX_SAFE_INTEGER + 2;
          const read = readWorkshopBlobWithinLimit(blobRead(chunks, declared), maximum);

          if (declared > maximum) {
            await expect(read).rejects.toMatchObject({
              name: WorkshopBlobReadLimitError.name, maximumSizeInBytes: maximum, declaredSizeInBytes: declared, bytesRead: 0,
            });
            return;
          }
          if (!Number.isSafeInteger(declared) || declared < 0) {
            await expect(read).rejects.toMatchObject({ name: WorkshopBlobReadIntegrityError.name, bytesRead: 0 });
            return;
          }
          // The first prefix of the stream that passes the declared size ends the read.
          let prefix = 0;
          for (const chunk of chunks) {
            prefix += chunk.byteLength;
            if (prefix > declared) break;
          }
          if (prefix > maximum) {
            await expect(read).rejects.toMatchObject({ name: WorkshopBlobReadLimitError.name, bytesRead: prefix });
          } else if (prefix !== declared) {
            await expect(read).rejects.toMatchObject({
              name: WorkshopBlobReadIntegrityError.name, declaredSizeInBytes: declared, bytesRead: prefix,
            });
          } else {
            expect([...await read]).toEqual(chunks.flatMap((chunk) => [...chunk]));
          }
        },
      ),
      { numRuns: 300, seed: 20261220 },
    );
  });
});
