'use client';

import {
  REGISTRY_PREVIEW_MAX_RELEASES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
} from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import * as Effect from 'effect/Effect';

import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { anyAbortSignal } from '@daoyuan/embed/host/abort-signal';

import {
  WorkshopPreviewReleaseDocumentReadError,
  type WorkshopPreviewRegistryResourceBytesPort,
  type WorkshopPreviewReleaseDocumentFetchResourceV1,
} from './session';

/** Exact, authenticated public resource access supplied by the Registry owner. */
export type WorkshopPreviewRegistryResourceReader = Readonly<{
  assertResource(input: WorkshopPreviewReleaseDocumentFetchResourceV1): WorkshopPreviewReleaseDocumentFetchResourceV1;
  readBytes(
    resource: WorkshopPreviewReleaseDocumentFetchResourceV1,
    options: Readonly<{ signal: AbortSignal }>,
  ): Promise<Uint8Array>;
}>;

export const RELEASE_DOCUMENT_FETCH_CONCURRENCY = 6;
const RELEASE_DOCUMENT_REQUEST_DEADLINE_MS = 30_000;

function requireReleaseDocumentResource(
  input: WorkshopPreviewReleaseDocumentFetchResourceV1,
  reader: WorkshopPreviewRegistryResourceReader,
): WorkshopPreviewReleaseDocumentFetchResourceV1 {
  if (
    !Number.isSafeInteger(input.byteLength)
    || input.byteLength < 1
    || input.byteLength > RELEASE_DOCUMENT_MAX_CANONICAL_BYTES
  ) {
    throw new WorkshopPreviewReleaseDocumentReadError();
  }
  return reader.assertResource({
    url: input.url,
    byteLength: input.byteLength,
  });
}

function releaseDocumentReadTimedOut(): DOMException {
  return new DOMException(
    'Workshop preview ReleaseDocument read exceeded its deadline',
    'TimeoutError',
  );
}

/**
 * Reads a closure plan at most six documents at a time. Queue time belongs to
 * the batch deadline; each active read gets its own deadline, covering the
 * response and the complete body together. The first failure interrupts the
 * other reads, which aborts their requests, and starts no queued document.
 */
const fetchReleaseDocumentPlan = Effect.fn('previewer.read-release-documents')(function* (
  resources: readonly WorkshopPreviewReleaseDocumentFetchResourceV1[],
  totalBytes: number,
  options: Readonly<{
    reader: WorkshopPreviewRegistryResourceReader;
    signal: AbortSignal;
  }>,
) {
  let completedDocumentCount = 0;
  let completedBytes = 0;
  const concurrency = Math.min(
    resources.length,
    RELEASE_DOCUMENT_FETCH_CONCURRENCY,
  );
  const read = (resource: WorkshopPreviewReleaseDocumentFetchResourceV1) => Effect.tryPromise({
    // The caller's signal reaches the read directly, so a caller that leaves
    // aborts it with its own reason.
    try: async (signal) => {
      const combined = anyAbortSignal([options.signal, signal]);
      combined.throwIfAborted();
      const bytes = await options.reader.readBytes(resource, { signal: combined });
      combined.throwIfAborted();
      return bytes;
    },
    catch: (cause) => cause,
  }).pipe(
    Effect.timeoutOrElse({
      duration: RELEASE_DOCUMENT_REQUEST_DEADLINE_MS,
      orElse: () => Effect.fail(releaseDocumentReadTimedOut()),
    }),
    Effect.tap(() => Effect.sync(() => {
      completedDocumentCount += 1;
      completedBytes += resource.byteLength;
    })),
  );
  const documents = yield* Effect.forEach(resources, read, { concurrency }).pipe(
    Effect.mapError((cause) => new WorkshopPreviewReleaseDocumentReadError(undefined, { cause }, {
      documentCount: resources.length,
      totalBytes,
      completedDocumentCount,
      completedBytes,
      concurrency,
    })),
  );
  return Object.freeze(documents);
});

/**
 * Authenticates only a Preview Worker-issued closure plan. Raw bytes return
 * directly to that Worker's one-use continuation and never enter React state.
 */
export function createWorkshopPreviewRegistryResourceBytesPort(
  reader: WorkshopPreviewRegistryResourceReader,
  { runner = liveRunner }: Readonly<{ runner?: EffectRunner }> = {},
): WorkshopPreviewRegistryResourceBytesPort {
  return Object.freeze({
    fetchReleaseDocuments(resources, { signal }) {
      return runPromise(Effect.gen(function* () {
        signal.throwIfAborted();
        if (resources.length > REGISTRY_PREVIEW_MAX_RELEASES) {
          throw new WorkshopPreviewReleaseDocumentReadError({
            budget: 'releases',
            actual: resources.length,
            limit: REGISTRY_PREVIEW_MAX_RELEASES,
          });
        }
        const authenticated = resources.map((resource) => requireReleaseDocumentResource(resource, reader));
        const totalBytes = authenticated.reduce(
          (total, resource) => total + resource.byteLength,
          0,
        );
        if (
          !Number.isSafeInteger(totalBytes)
          || totalBytes > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES
        ) {
          throw new WorkshopPreviewReleaseDocumentReadError({
            budget: 'releaseDocumentBytes',
            actual: totalBytes,
            limit: REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
          });
        }
        return yield* fetchReleaseDocumentPlan(authenticated, totalBytes, {
          reader,
          signal,
        });
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.mapError((error) => (
          signal.aborted || error instanceof WorkshopPreviewReleaseDocumentReadError
            ? error
            : new WorkshopPreviewReleaseDocumentReadError(undefined, { cause: error })
        )),
      ), { runner });
    },
  });
}
