import 'server-only';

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

function assertMaximumSize(maximumSizeInBytes: number): void {
  if (!Number.isSafeInteger(maximumSizeInBytes) || maximumSizeInBytes <= 0) {
    throw new RangeError('maximumSizeInBytes must be a positive safe integer');
  }
}

/** Buffers a Blob only after enforcing both declared and streamed byte limits. */
export async function readWorkshopBlobWithinLimit(
  blob: WorkshopBlobRead,
  maximumSizeInBytes: number,
): Promise<Buffer> {
  assertMaximumSize(maximumSizeInBytes);
  if (blob.metadata.size > maximumSizeInBytes) {
    await blob.stream.cancel();
    throw new WorkshopBlobReadLimitError(maximumSizeInBytes, blob.metadata.size, 0);
  }

  const reader = blob.stream.getReader();
  const chunks: Buffer[] = [];
  let byteLength = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      byteLength += value.byteLength;
      if (byteLength > maximumSizeInBytes) {
        await reader.cancel();
        throw new WorkshopBlobReadLimitError(maximumSizeInBytes, blob.metadata.size, byteLength);
      }
      chunks.push(Buffer.from(value));
    }
  } finally {
    reader.releaseLock();
  }

  if (byteLength !== blob.metadata.size) {
    throw new WorkshopBlobReadIntegrityError(blob.metadata.size, byteLength);
  }
  return Buffer.concat(chunks, byteLength);
}
