import * as Effect from 'effect/Effect';

import {
  readAuthenticatedExactResource,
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

/**
 * Reads one ReleaseDocument's exact bytes. Without a caller `signal`, the read
 * is cancelled by interrupting it.
 */
export function readReleaseDocumentBytes(
  input: Readonly<{ url: string; byteLength: number }>,
  options: Readonly<{
    fetch?: WorkshopConsumerReleaseDocumentFetch;
    signal?: AbortSignal;
  }>,
): Effect.Effect<Uint8Array, unknown> {
  return readAuthenticatedExactResource(input, options).pipe(
    Effect.mapError((error) => (options.signal?.aborted === true
      ? error
      : new WorkshopConsumerReleaseDocumentReadError({ cause: error }))),
  );
}
