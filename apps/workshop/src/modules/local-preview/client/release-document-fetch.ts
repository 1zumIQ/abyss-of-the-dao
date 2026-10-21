'use client';

import {
  REGISTRY_PREVIEW_MAX_RELEASES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@/modules/registry/domain';

import {
  assertWorkshopAuthenticatedExactResource,
  readWorkshopAuthenticatedExactResourceBytes,
  type WorkshopAuthenticatedExactResource,
  type WorkshopAuthenticatedResourceFetch,
} from '@/modules/registry/client/authenticated-resource-reader';

import {
  WorkshopPreviewReleaseDocumentReadError,
  type WorkshopPreviewRegistryResourceBytesPort,
  type WorkshopPreviewReleaseDocumentFetchResourceV1,
} from './session';

export type WorkshopPreviewRegistryResourceFetch =
  WorkshopAuthenticatedResourceFetch;

export type WorkshopPreviewRegistryResourceFetchOptions = Readonly<{
  fetch?: WorkshopPreviewRegistryResourceFetch;
}>;

export const WORKSHOP_PREVIEW_RELEASE_DOCUMENT_FETCH_CONCURRENCY = 6;

function requireReleaseDocumentResource(
  input: WorkshopPreviewReleaseDocumentFetchResourceV1,
): WorkshopAuthenticatedExactResource {
  if (
    !Number.isSafeInteger(input.byteLength)
    || input.byteLength < 1
    || input.byteLength > RELEASE_DOCUMENT_MAX_CANONICAL_BYTES
  ) {
    throw new WorkshopPreviewReleaseDocumentReadError();
  }
  return assertWorkshopAuthenticatedExactResource({
    url: input.url,
    byteLength: input.byteLength,
  });
}

async function fetchReleaseDocumentPlan(
  resources: readonly WorkshopAuthenticatedExactResource[],
  totalBytes: number,
  options: Readonly<{
    fetch?: WorkshopPreviewRegistryResourceFetch;
    signal: AbortSignal;
  }>,
): Promise<readonly Uint8Array[]> {
  const documents = new Array<Uint8Array>(resources.length);
  let nextIndex = 0;
  let completedDocumentCount = 0;
  let completedBytes = 0;
  const concurrency = Math.min(
    resources.length,
    WORKSHOP_PREVIEW_RELEASE_DOCUMENT_FETCH_CONCURRENCY,
  );
  const fetchNext = async (): Promise<void> => {
    while (true) {
      options.signal.throwIfAborted();
      const index = nextIndex;
      nextIndex += 1;
      const resource = resources[index];
      if (!resource) return;
      documents[index] = await readWorkshopAuthenticatedExactResourceBytes(
        resource,
        options,
      );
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
  options: WorkshopPreviewRegistryResourceFetchOptions = {},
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
        const authenticated = resources.map(requireReleaseDocumentResource);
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
          fetch: options.fetch,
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
