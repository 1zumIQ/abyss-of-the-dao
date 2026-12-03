import { describe, expect, it, vi } from 'vitest';

import {
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  REGISTRY_PREVIEW_MAX_RELEASES,
} from '@daoyuan/domain/registry/snapshot';
import { RELEASE_DOCUMENT_MAX_CANONICAL_BYTES } from '@daoyuan/domain/registry/snapshot-limits';

import {
  RELEASE_DOCUMENT_FETCH_CONCURRENCY,
  createWorkshopPreviewRegistryResourceBytesPort as createResourcePort,
} from '@daoyuan/previewer/workshop/client/release-document-fetch';
import {
  WorkshopPreviewReleaseDocumentReadError,
} from '@daoyuan/previewer/workshop/client/session';

import {
  assertWorkshopAuthenticatedExactResource,
  readWorkshopAuthenticatedExactResourceBytes,
  type WorkshopAuthenticatedResourceFetch,
} from '@daoyuan/registry/client/authenticated-resource-reader';

function createWorkshopPreviewRegistryResourceBytesPort(options: { fetch?: WorkshopAuthenticatedResourceFetch }) {
  return createResourcePort({
    assertResource: assertWorkshopAuthenticatedExactResource,
    readBytes: (resource, { signal }) => readWorkshopAuthenticatedExactResourceBytes(resource, {
      signal,
      fetch: options.fetch,
    }),
  });
}

function jsonResponse(bytes: Uint8Array, headers: HeadersInit = {}): Response {
  return new Response(Uint8Array.from(bytes).buffer, {
    status: 200,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Length': String(bytes.byteLength),
      ...headers,
    },
  });
}

describe('authenticated Preview closure resource fetch', () => {
  it('omits credentials, rejects redirects, and returns exact bounded bytes', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const fetchResource = vi.fn(async () => jsonResponse(bytes));
    const port = createWorkshopPreviewRegistryResourceBytesPort({
      fetch: fetchResource,
    });
    const controller = new AbortController();

    await expect(port.fetchReleaseDocuments([{
      url: 'https://workshop-content.example/packages/release-document.json',
      byteLength: bytes.byteLength,
    }], { signal: controller.signal })).resolves.toEqual([bytes]);
    expect(fetchResource).toHaveBeenCalledWith(
      'https://workshop-content.example/packages/release-document.json',
      {
        method: 'GET',
        credentials: 'omit',
        redirect: 'error',
        cache: 'force-cache',
        signal: expect.any(AbortSignal),
        headers: { Accept: 'application/json' },
      },
    );
  });

  it('fails closed before fetch for unauthenticated URLs and plan budgets', async () => {
    const fetchResource = vi.fn();
    const port = createWorkshopPreviewRegistryResourceBytesPort({
      fetch: fetchResource,
    });
    const signal = new AbortController().signal;
    await expect(port.fetchReleaseDocuments([{
      url: 'http://workshop-content.example/release-document.json',
      byteLength: 1,
    }], { signal })).rejects.toBeInstanceOf(
      WorkshopPreviewReleaseDocumentReadError,
    );
    // Every document is legal on its own; only their sum leaves the closure budget,
    // and the refusal names the dimension it measured.
    const perDocumentCap = RELEASE_DOCUMENT_MAX_CANONICAL_BYTES;
    const aggregateCount = Math.floor(
      REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES / perDocumentCap,
    ) + 1;
    await expect(port.fetchReleaseDocuments(
      Array.from({ length: aggregateCount }, (_, index) => ({
        url: `https://workshop-content.example/${index}.json`,
        byteLength: perDocumentCap,
      })),
      { signal },
    )).rejects.toMatchObject({
      profileViolation: {
        budget: 'releaseDocumentBytes',
        actual: aggregateCount * perDocumentCap,
        limit: REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
      },
    });
    await expect(port.fetchReleaseDocuments(Array.from(
      { length: REGISTRY_PREVIEW_MAX_RELEASES + 1 },
      (_, index) => ({
        url: `https://workshop-content.example/${index}.json`,
        byteLength: 1,
      }),
    ), { signal })).rejects.toMatchObject({
      profileViolation: {
        budget: 'releases',
        actual: REGISTRY_PREVIEW_MAX_RELEASES + 1,
        limit: REGISTRY_PREVIEW_MAX_RELEASES,
      },
    });
    expect(fetchResource).not.toHaveBeenCalled();
  });

  it('limits an authenticated closure plan to six concurrent fetches', async () => {
    let active = 0;
    let maximumActive = 0;
    const releases: Array<() => void> = [];
    let firstBatchStarted!: () => void;
    const firstBatch = new Promise<void>((resolve) => { firstBatchStarted = resolve; });
    let allFetchesStarted!: () => void;
    const allFetches = new Promise<void>((resolve) => { allFetchesStarted = resolve; });
    let fetchCount = 0;
    const fetchResource = vi.fn(async (input: RequestInfo | URL) => {
      const ordinal = Number(
        new URL(input.toString()).pathname.slice(1, -'.json'.length),
      );
      fetchCount += 1;
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise<void>((resolve) => {
        releases.push(resolve);
        if (fetchCount === RELEASE_DOCUMENT_FETCH_CONCURRENCY) firstBatchStarted();
        if (fetchCount === 8) allFetchesStarted();
      });
      active -= 1;
      return jsonResponse(new Uint8Array([ordinal + 1]));
    });
    const resources = Array.from({ length: 8 }, (_, index) => ({
      url: `https://workshop-content.example/${index}.json`,
      byteLength: 1,
    }));
    const port = createWorkshopPreviewRegistryResourceBytesPort({
      fetch: fetchResource,
    });
    const fetching = port.fetchReleaseDocuments(resources, {
      signal: new AbortController().signal,
    });

    await firstBatch;
    expect(fetchResource).toHaveBeenCalledTimes(RELEASE_DOCUMENT_FETCH_CONCURRENCY);
    releases.splice(0).reverse().forEach((release) => release());
    await allFetches;
    expect(fetchResource).toHaveBeenCalledTimes(8);
    releases.splice(0).reverse().forEach((release) => release());

    await expect(fetching).resolves.toEqual(resources.map(
      (_resource, index) => new Uint8Array([index + 1]),
    ));
    expect(maximumActive).toBe(
      RELEASE_DOCUMENT_FETCH_CONCURRENCY,
    );
  });

  it('validates decoded bytes instead of compressed Content-Length', async () => {
    const decoded = new Uint8Array([1, 2, 3, 4]);
    const compressedResponse = jsonResponse(decoded, {
      'Content-Encoding': 'br',
      'Content-Length': '2',
    });
    const port = createWorkshopPreviewRegistryResourceBytesPort({
      fetch: async () => compressedResponse.clone(),
    });
    await expect(port.fetchReleaseDocuments([{
      url: 'https://workshop-content.example/release-document.json',
      byteLength: decoded.byteLength,
    }], { signal: new AbortController().signal })).resolves.toEqual([decoded]);

    const invalidLengthPort = createWorkshopPreviewRegistryResourceBytesPort({
      fetch: async () => jsonResponse(decoded, {
        'Content-Encoding': 'br',
        'Content-Length': '9007199254740992',
      }),
    });
    await expect(invalidLengthPort.fetchReleaseDocuments([{
      url: 'https://workshop-content.example/release-document.json',
      byteLength: decoded.byteLength,
    }], { signal: new AbortController().signal })).rejects.toBeInstanceOf(
      WorkshopPreviewReleaseDocumentReadError,
    );

    const invalidDecodedBodyPort = createWorkshopPreviewRegistryResourceBytesPort({
      fetch: async () => jsonResponse(new Uint8Array([1, 2, 3]), {
        'Content-Encoding': 'br',
        'Content-Length': '2',
      }),
    });
    await expect(invalidDecodedBodyPort.fetchReleaseDocuments([{
      url: 'https://workshop-content.example/release-document.json',
      byteLength: decoded.byteLength,
    }], { signal: new AbortController().signal })).rejects.toBeInstanceOf(
      WorkshopPreviewReleaseDocumentReadError,
    );
  });

  it('propagates an abort without awaiting hostile stream cancellation', async () => {
    const cancelled = vi.fn(() => new Promise<void>(() => undefined));
    let readingStarted!: () => void;
    const started = new Promise<void>((resolve) => { readingStarted = resolve; });
    const response = new Response(new ReadableStream<Uint8Array>({
      pull() {
        readingStarted();
        return new Promise<void>(() => undefined);
      },
      cancel: cancelled,
    }, { highWaterMark: 0 }), { headers: { 'Content-Type': 'application/json' } });
    const port = createWorkshopPreviewRegistryResourceBytesPort({ fetch: async () => response });
    const controller = new AbortController();
    const failure = new Error('ReleaseDocument deadline exceeded');
    const result = port.fetchReleaseDocuments([{
      url: 'https://workshop-content.example/release.json', byteLength: 4,
    }], { signal: controller.signal });
    await started;
    controller.abort(failure);
    await expect(result).rejects.toMatchObject({ cause: failure });
    expect(cancelled).toHaveBeenCalled();
  });

  it('preserves timeout cause and completed work without attaching document contents', async () => {
    const controller = new AbortController();
    const timeout = new Error('ReleaseDocument deadline exceeded');
    let allFetchesStarted!: () => void;
    const allFetches = new Promise<void>((resolve) => { allFetchesStarted = resolve; });
    let fetchCount = 0;
    const fetchResource = vi.fn(async (input: RequestInfo | URL) => {
      fetchCount += 1;
      if (fetchCount === 7) allFetchesStarted();
      const index = Number(new URL(input.toString()).pathname.slice(1, -5));
      if (index === 0) return jsonResponse(new Uint8Array([1, 2]));
      return new Promise<Response>(() => undefined);
    });
    const resources = Array.from({ length: 7 }, (_, index) => ({
      url: `https://workshop-content.example/${index}.json`, byteLength: 2,
    }));
    const port = createWorkshopPreviewRegistryResourceBytesPort({ fetch: fetchResource });
    const reading = port.fetchReleaseDocuments(resources, { signal: controller.signal });
    await allFetches;
    expect(fetchResource).toHaveBeenCalledTimes(7);
    controller.abort(timeout);
    await expect(reading).rejects.toMatchObject({
      cause: timeout,
      workload: {
        documentCount: 7, totalBytes: 14, completedDocumentCount: 1,
        completedBytes: 2, concurrency: 6,
      },
    });
  });

  it.each([
    new Response('redirect', {
      status: 302,
      headers: { Location: 'https://other.example/' },
    }),
    jsonResponse(
      new Uint8Array([1, 2]),
      { 'Content-Type': 'text/plain' },
    ),
    jsonResponse(
      new Uint8Array([1, 2]),
      { 'Content-Length': '3' },
    ),
    jsonResponse(new Uint8Array([1, 2, 3])),
  ])('maps an invalid HTTP representation to its Preview error', async (response) => {
    const port = createWorkshopPreviewRegistryResourceBytesPort({
      fetch: async () => response.clone(),
    });
    await expect(port.fetchReleaseDocuments([{
      url: 'https://workshop-content.example/release-document.json',
      byteLength: 2,
    }], { signal: new AbortController().signal })).rejects.toBeInstanceOf(
      WorkshopPreviewReleaseDocumentReadError,
    );
  });
});
