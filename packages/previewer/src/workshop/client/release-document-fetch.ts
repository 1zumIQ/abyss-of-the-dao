'use client';

import {
  REGISTRY_PREVIEW_MAX_RELEASES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
} from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';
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

async function fetchReleaseDocumentPlan(
  resources: readonly WorkshopPreviewReleaseDocumentFetchResourceV1[],
  totalBytes: number,
  options: Readonly<{
    reader: WorkshopPreviewRegistryResourceReader;
    signal: AbortSignal;
  }>,
): Promise<readonly Uint8Array[]> {
  const documents = new Array<Uint8Array>(resources.length);
  let nextIndex = 0;
  let completedDocumentCount = 0;
  let completedBytes = 0;
  const concurrency = Math.min(
    resources.length,
    RELEASE_DOCUMENT_FETCH_CONCURRENCY,
  );
  const fetchNext = async (): Promise<void> => {
    while (true) {
      options.signal.throwIfAborted();
      const index = nextIndex;
      nextIndex += 1;
      const resource = resources[index];
      if (!resource) return;
      // Queue time belongs to the batch deadline. Each active read gets its
      // own deadline, covering the response and complete body together.
      const controller = new AbortController();
      const signal = anyAbortSignal([options.signal, controller.signal]);
      const deadline = setTimeout(() => controller.abort(new DOMException(
        'Workshop preview ReleaseDocument read exceeded its deadline',
        'TimeoutError',
      )), RELEASE_DOCUMENT_REQUEST_DEADLINE_MS);
      try {
        documents[index] = await options.reader.readBytes(resource, { signal });
        signal.throwIfAborted();
      } finally {
        clearTimeout(deadline);
      }
      completedDocumentCount += 1;
      completedBytes += resource.byteLength;
    }
  };
  try {
    await Promise.all(Array.from({ length: concurrency }, fetchNext));
  } catch (cause) {
    throw new WorkshopPreviewReleaseDocumentReadError(undefined, { cause }, {
      documentCount: resources.length,
      totalBytes,
      completedDocumentCount,
      completedBytes,
      concurrency,
    });
  }
  return Object.freeze(documents);
}

/**
 * Authenticates only a Preview Worker-issued closure plan. Raw bytes return
 * directly to that Worker's one-use continuation and never enter React state.
 */
export function createWorkshopPreviewRegistryResourceBytesPort(
  reader: WorkshopPreviewRegistryResourceReader,
): WorkshopPreviewRegistryResourceBytesPort {
  return Object.freeze({
    async fetchReleaseDocuments(resources, { signal }) {
      try {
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
        return await fetchReleaseDocumentPlan(authenticated, totalBytes, {
          reader,
          signal,
        });
      } catch (error) {
        if (signal.aborted) throw error;
        if (error instanceof WorkshopPreviewReleaseDocumentReadError) {
          throw error;
        }
        throw new WorkshopPreviewReleaseDocumentReadError(undefined, { cause: error });
      }
    },
  });
}
