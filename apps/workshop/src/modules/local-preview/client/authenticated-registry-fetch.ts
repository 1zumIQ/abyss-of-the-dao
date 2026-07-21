'use client';

import {
  REGISTRY_PREVIEW_MAX_RELEASES,
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@/modules/registry/domain';

import type {
  WorkshopPreviewRegistryResourceBytesPort,
  WorkshopPreviewReleaseDocumentFetchResourceV1,
} from './workshop-preview-session';

export type WorkshopPreviewRegistryResourceFetch = (
  input: RequestInfo | URL,
  init?: RequestInit,
) => Promise<Response>;

export type WorkshopPreviewRegistryResourceFetchOptions = Readonly<{
  fetch?: WorkshopPreviewRegistryResourceFetch;
}>;

class WorkshopPreviewRegistryResourceReadError extends Error {}

function resolveFetch(
  fetchOption: WorkshopPreviewRegistryResourceFetch | undefined,
): WorkshopPreviewRegistryResourceFetch {
  if (fetchOption) return fetchOption;
  if (typeof globalThis.fetch !== 'function') {
    throw new WorkshopPreviewRegistryResourceReadError();
  }
  return globalThis.fetch.bind(globalThis);
}

function requireAuthenticatedResource(
  input: WorkshopPreviewReleaseDocumentFetchResourceV1,
): Readonly<{ url: string; byteLength: number }> {
  let url: URL;
  try {
    url = new URL(input.url);
  } catch {
    throw new WorkshopPreviewRegistryResourceReadError();
  }
  if (
    url.protocol !== 'https:'
    || url.username !== ''
    || url.password !== ''
    || url.search !== ''
    || url.hash !== ''
    || url.toString() !== input.url
    || !Number.isSafeInteger(input.byteLength)
    || input.byteLength < 1
    || input.byteLength > RELEASE_DOCUMENT_MAX_CANONICAL_BYTES
  ) {
    throw new WorkshopPreviewRegistryResourceReadError();
  }
  return Object.freeze({ url: input.url, byteLength: input.byteLength });
}

async function readExactResponseBytes(
  response: Response,
  expectedByteLength: number,
): Promise<Uint8Array> {
  if (
    !response.ok
    || response.redirected
    || response.type === 'opaqueredirect'
    || response.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
      !== 'application/json'
  ) {
    throw new WorkshopPreviewRegistryResourceReadError();
  }
  const contentLength = response.headers.get('content-length');
  const contentEncoding = response.headers.get('content-encoding')
    ?.trim()
    .toLowerCase();
  if (contentLength !== null) {
    if (!/^(?:0|[1-9][0-9]*)$/u.test(contentLength)) {
      throw new WorkshopPreviewRegistryResourceReadError();
    }
    const parsedContentLength = Number(contentLength);
    if (
      !Number.isSafeInteger(parsedContentLength)
      || (
        (contentEncoding === undefined
          || contentEncoding === ''
          || contentEncoding === 'identity')
        && parsedContentLength !== expectedByteLength
      )
    ) {
      throw new WorkshopPreviewRegistryResourceReadError();
    }
  }
  const reader = response.body?.getReader();
  if (!reader) throw new WorkshopPreviewRegistryResourceReadError();
  const output = new Uint8Array(expectedByteLength);
  let offset = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      if (!(result.value instanceof Uint8Array)) {
        throw new WorkshopPreviewRegistryResourceReadError();
      }
      if (offset + result.value.byteLength > expectedByteLength) {
        throw new WorkshopPreviewRegistryResourceReadError();
      }
      output.set(result.value, offset);
      offset += result.value.byteLength;
    }
  } catch (error) {
    await reader.cancel().catch(() => undefined);
    if (error instanceof WorkshopPreviewRegistryResourceReadError) throw error;
    throw new WorkshopPreviewRegistryResourceReadError();
  } finally {
    reader.releaseLock();
  }
  if (offset !== expectedByteLength) {
    throw new WorkshopPreviewRegistryResourceReadError();
  }
  return output;
}

/**
 * Fetches only a Worker-issued public plan. Raw bytes return directly to that
 * Worker's one-use continuation and never enter the React store.
 */
export function createWorkshopPreviewRegistryResourceBytesPort(
  options: WorkshopPreviewRegistryResourceFetchOptions = {},
): WorkshopPreviewRegistryResourceBytesPort {
  const fetchResource = resolveFetch(options.fetch);
  return Object.freeze({
    async fetchReleaseDocuments(resources, { signal }) {
      if (resources.length > REGISTRY_PREVIEW_MAX_RELEASES) {
        throw new WorkshopPreviewRegistryResourceReadError();
      }
      const authenticated = resources.map(requireAuthenticatedResource);
      const totalBytes = authenticated.reduce(
        (total, resource) => total + resource.byteLength,
        0,
      );
      if (totalBytes > REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES) {
        throw new WorkshopPreviewRegistryResourceReadError();
      }
      const documents = await Promise.all(authenticated.map(async (resource) => {
        const response = await fetchResource(resource.url, {
          method: 'GET',
          credentials: 'omit',
          redirect: 'error',
          cache: 'force-cache',
          signal,
          headers: { Accept: 'application/json' },
        });
        return readExactResponseBytes(response, resource.byteLength);
      }));
      return Object.freeze(documents);
    },
  });
}
