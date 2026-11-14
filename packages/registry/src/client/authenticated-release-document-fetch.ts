import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';

import {
  readWorkshopAuthenticatedExactResourceBytes,
  type WorkshopAuthenticatedResourceFetch,
} from './authenticated-resource-reader';

export type WorkshopConsumerReleaseDocumentFetch =
  WorkshopAuthenticatedResourceFetch;

export class WorkshopConsumerReleaseDocumentReadError extends Error {
  constructor(options?: ErrorOptions) {
    super('Workshop ReleaseDocument could not be read safely', options);
    this.name = 'WorkshopConsumerReleaseDocumentReadError';
  }
}

function requireReleaseDocumentResource(
  input: Readonly<{ url: string; byteLength: number }>,
): Readonly<{ url: string; byteLength: number }> {
  if (
    !Number.isSafeInteger(input.byteLength)
    || input.byteLength < 1
    || input.byteLength > RELEASE_DOCUMENT_MAX_CANONICAL_BYTES
  ) {
    throw new WorkshopConsumerReleaseDocumentReadError();
  }
  return Object.freeze({ ...input });
}

export async function fetchAuthenticatedReleaseDocumentBytes(
  input: Readonly<{ url: string; byteLength: number }>,
  options: Readonly<{
    fetch?: WorkshopConsumerReleaseDocumentFetch;
    signal: AbortSignal;
  }>,
): Promise<Uint8Array> {
  try {
    return await readWorkshopAuthenticatedExactResourceBytes(
      requireReleaseDocumentResource(input),
      options,
    );
  } catch (error) {
    if (options.signal.aborted) throw error;
    if (error instanceof WorkshopConsumerReleaseDocumentReadError) throw error;
    throw new WorkshopConsumerReleaseDocumentReadError({ cause: error });
  }
}
