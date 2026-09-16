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
} from './workshop-preview-session';

export type WorkshopPreviewRegistryResourceFetch =
  WorkshopAuthenticatedResourceFetch;

export type WorkshopPreviewRegistryResourceFetchOptions = Readonly<{
  fetch?: WorkshopPreviewRegistryResourceFetch;
  onMemoryUsage?(
    usage: Readonly<{
      retainedBytes: number;
      reservedBytes: number;
      liveBytes: number;
      highWaterBytes: number;
    }>,
  ): void;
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
  options: Readonly<{
    fetch?: WorkshopPreviewRegistryResourceFetch;
    signal: AbortSignal;
    onMemoryUsage?: WorkshopPreviewRegistryResourceFetchOptions['onMemoryUsage'];
  }>,
): Promise<readonly Uint8Array[]> {
  const documents = new Array<Uint8Array>(resources.length);
  let nextIndex = 0;
  let reservedBytes = 0;
  let retainedBytes = 0;
  let highWaterBytes = 0;
  const reportMemoryUsage = (): void => {
    const liveBytes = retainedBytes + reservedBytes;
    if (liveBytes > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES) {
      throw new WorkshopPreviewReleaseDocumentReadError({
        budget: 'releaseDocumentBytes',
        actual: liveBytes,
        limit: REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
      });
    }
    highWaterBytes = Math.max(highWaterBytes, liveBytes);
    options.onMemoryUsage?.(Object.freeze({
      retainedBytes,
      reservedBytes,
      liveBytes,
      highWaterBytes,
    }));
  };
  const fetchNext = async (): Promise<void> => {
    while (true) {
      options.signal.throwIfAborted();
      const index = nextIndex;
      nextIndex += 1;
      const resource = resources[index];
      if (!resource) return;
      reservedBytes += resource.byteLength;
      reportMemoryUsage();
      try {
        const bytes = await readWorkshopAuthenticatedExactResourceBytes(
          resource,
          options,
        );
        reservedBytes -= resource.byteLength;
        retainedBytes += bytes.byteLength;
        documents[index] = bytes;
        reportMemoryUsage();
      } catch (error) {
        reservedBytes -= resource.byteLength;
        reportMemoryUsage();
        throw error;
      }
    }
  };
  await Promise.all(Array.from(
    {
      length: Math.min(
        resources.length,
        WORKSHOP_PREVIEW_RELEASE_DOCUMENT_FETCH_CONCURRENCY,
      ),
    },
    fetchNext,
  ));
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
        return await fetchReleaseDocumentPlan(authenticated, {
          fetch: options.fetch,
          signal,
          onMemoryUsage: options.onMemoryUsage,
        });
      } catch (error) {
        if (signal.aborted) throw error;
        if (error instanceof WorkshopPreviewReleaseDocumentReadError) {
          throw error;
        }
        throw new WorkshopPreviewReleaseDocumentReadError();
      }
    },
  });
}
