'use client';

import { registryDocumentBudgetViolation } from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
import * as Effect from 'effect/Effect';

import type { ReleaseDocumentLoadFailureReason } from '@daoyuan/previewer/domain/errors';
import { liveRunner, runPromise, type EffectRunner } from '@daoyuan/effect-kit/run';
import { anyAbortSignal } from '@daoyuan/embed/host/abort-signal';
import { isLowMemoryClient, readDeviceMemory } from './memory-budget';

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
export const LOW_MEMORY_RELEASE_DOCUMENT_FETCH_CONCURRENCY = 2;
const RELEASE_DOCUMENT_REQUEST_DEADLINE_MS = 30_000;

export function resolveReleaseDocumentFetchConcurrency(
  resourceCount: number,
  deviceMemory?: number,
): number {
  const maximum = isLowMemoryClient(deviceMemory)
    ? LOW_MEMORY_RELEASE_DOCUMENT_FETCH_CONCURRENCY
    : RELEASE_DOCUMENT_FETCH_CONCURRENCY;
  return Math.min(resourceCount, maximum);
}

function requireReleaseDocumentResource(
  input: WorkshopPreviewReleaseDocumentFetchResourceV1,
  reader: WorkshopPreviewRegistryResourceReader,
): WorkshopPreviewReleaseDocumentFetchResourceV1 {
  if (
    !Number.isSafeInteger(input.byteLength)
    || input.byteLength < 1
    || input.byteLength > RELEASE_DOCUMENT_MAX_CANONICAL_BYTES
  ) {
    throw new WorkshopPreviewReleaseDocumentReadError('resource-invalid');
  }
  return reader.assertResource({
    url: input.url,
    byteLength: input.byteLength,
  });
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
  const concurrency = resolveReleaseDocumentFetchConcurrency(resources.length, readDeviceMemory());
  const failed = (reason: ReleaseDocumentLoadFailureReason, cause?: unknown) => (
    new WorkshopPreviewReleaseDocumentReadError(reason, {
      ...(cause === undefined ? {} : { cause }),
      workload: { documentCount: resources.length, totalBytes, completedDocumentCount, completedBytes, concurrency },
    })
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
    catch: (cause) => failed('request-failed', cause),
  }).pipe(
    Effect.timeoutOrElse({
      duration: RELEASE_DOCUMENT_REQUEST_DEADLINE_MS,
      orElse: () => Effect.fail(failed('request-timeout')),
    }),
    Effect.tap(() => Effect.sync(() => {
      completedDocumentCount += 1;
      completedBytes += resource.byteLength;
    })),
  );
  return Object.freeze(yield* Effect.forEach(resources, read, { concurrency }));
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
        const authenticated = yield* Effect.try({
          try: () => {
            signal.throwIfAborted();
            return resources.map((resource) => requireReleaseDocumentResource(resource, reader));
          },
          catch: (cause) => (signal.aborted || cause instanceof WorkshopPreviewReleaseDocumentReadError
            ? cause : new WorkshopPreviewReleaseDocumentReadError('resource-invalid', { cause })),
        });
        const totalBytes = authenticated.reduce(
          (total, resource) => total + resource.byteLength,
          0,
        );
        const profileViolation = registryDocumentBudgetViolation(authenticated.length, totalBytes);
        if (profileViolation) {
          return yield* Effect.fail(new WorkshopPreviewReleaseDocumentReadError('size-limit-exceeded', { profileViolation }));
        }
        return yield* fetchReleaseDocumentPlan(authenticated, totalBytes, {
          reader,
          signal,
        });
      }), { runner });
    },
  });
}
