import { describe, expect, it, vi } from 'vitest';

import type { WorkshopBlobRead } from './port';
import {
  readWorkshopBlobWithinLimit,
  WorkshopBlobReadIntegrityError,
  WorkshopBlobReadLimitError,
} from './bounded-read';

function blobRead(chunks: Uint8Array[], declaredSize: number): WorkshopBlobRead {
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

describe('bounded Workshop Blob reads', () => {
  it('returns exact bytes within both metadata and stream limits', async () => {
    const result = await readWorkshopBlobWithinLimit(blobRead([
      Uint8Array.from([1, 2]),
      Uint8Array.from([3]),
    ], 3), 3);

    expect([...result]).toEqual([1, 2, 3]);
  });

  it('rejects oversized metadata before reading and cancels the stream', async () => {
    const blob = blobRead([Uint8Array.from([1])], 11);
    const cancel = vi.spyOn(blob.stream, 'cancel');

    await expect(readWorkshopBlobWithinLimit(blob, 10)).rejects.toMatchObject({
      name: WorkshopBlobReadLimitError.name,
      maximumSizeInBytes: 10,
      declaredSizeInBytes: 11,
      bytesRead: 0,
    });
    expect(cancel).toHaveBeenCalledTimes(1);
  });

  it('rejects a stream that exceeds its accepted metadata-bound limit', async () => {
    await expect(readWorkshopBlobWithinLimit(blobRead([
      Uint8Array.from([1, 2]),
      Uint8Array.from([3, 4]),
    ], 3), 3)).rejects.toMatchObject({
      name: WorkshopBlobReadLimitError.name,
      maximumSizeInBytes: 3,
      declaredSizeInBytes: 3,
      bytesRead: 4,
    });
  });

  it('rejects truncated bytes instead of trusting Blob metadata', async () => {
    await expect(readWorkshopBlobWithinLimit(
      blobRead([Uint8Array.from([1, 2])], 3),
      3,
    )).rejects.toMatchObject({
      name: WorkshopBlobReadIntegrityError.name,
      declaredSizeInBytes: 3,
      bytesRead: 2,
    });
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1])(
    'rejects invalid bound %s',
    async (maximumSizeInBytes) => {
      await expect(readWorkshopBlobWithinLimit(
        blobRead([], 0),
        maximumSizeInBytes,
      )).rejects.toBeInstanceOf(RangeError);
    },
  );
});
