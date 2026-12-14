import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';

import * as Effect from 'effect/Effect';

import { runPromise } from '@daoyuan/effect-kit/run';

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
  return Effect.try({
    try: () => requireReleaseDocumentResource(input),
    catch: (cause) => cause,
  }).pipe(
    Effect.flatMap((resource) => readAuthenticatedExactResource(resource, options)),
    Effect.mapError((error) => {
      if (options.signal?.aborted === true) return error;
      if (error instanceof WorkshopConsumerReleaseDocumentReadError) return error;
      return new WorkshopConsumerReleaseDocumentReadError({ cause: error });
    }),
  );
}

/** Promise form of `readReleaseDocumentBytes`; aborting rejects with the signal's reason. */
export function fetchAuthenticatedReleaseDocumentBytes(
  input: Readonly<{ url: string; byteLength: number }>,
  options: Readonly<{
    fetch?: WorkshopConsumerReleaseDocumentFetch;
    signal: AbortSignal;
  }>,
): Promise<Uint8Array> {
  return runPromise(readReleaseDocumentBytes(input, options), { signal: options.signal });
}
