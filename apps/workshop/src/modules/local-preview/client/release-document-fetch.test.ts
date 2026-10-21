import { describe, expect, it, vi } from 'vitest';

import {
  REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES,
  REGISTRY_PREVIEW_MAX_RELEASES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@/modules/registry/domain';

import {
  WORKSHOP_PREVIEW_RELEASE_DOCUMENT_FETCH_CONCURRENCY,
  createWorkshopPreviewRegistryResourceBytesPort,
} from './release-document-fetch';
import {
  WorkshopPreviewReleaseDocumentReadError,
} from './session';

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
        signal: controller.signal,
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
    await expect(port.fetchReleaseDocuments(Array.from(
      { length: REGISTRY_PREVIEW_MAX_RELEASES + 1 },
      (_, index) => ({
        url: `https://workshop-content.example/${index}.json`,
        byteLength: 1,
      }),
    ), { signal })).rejects.toBeInstanceOf(
      WorkshopPreviewReleaseDocumentReadError,
    );
    // Every document is legal on its own; only their sum leaves the closure budget,
    // and the refusal names the dimension it measured.
    const perDocumentCap = RELEASE_DOCUMENT_MAX_CANONICAL_BYTES;
    const aggregateCount = Math.floor(
      REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES / perDocumentCap,
    ) + 1;
    expect(aggregateCount * perDocumentCap)
      .toBeGreaterThan(REGISTRY_PREVIEW_MAX_RELEASE_DOCUMENT_BYTES);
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
    const fetchResource = vi.fn(async (input: RequestInfo | URL) => {
      const ordinal = Number(
        new URL(input.toString()).pathname.slice(1, -'.json'.length),
      );
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise<void>((resolve) => releases.push(resolve));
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

    await vi.waitFor(() => {
      expect(fetchResource).toHaveBeenCalledTimes(
        WORKSHOP_PREVIEW_RELEASE_DOCUMENT_FETCH_CONCURRENCY,
      );
    });
    expect(maximumActive).toBe(
      WORKSHOP_PREVIEW_RELEASE_DOCUMENT_FETCH_CONCURRENCY,
    );
    releases.splice(0).reverse().forEach((release) => release());
    await vi.waitFor(() => expect(fetchResource).toHaveBeenCalledTimes(8));
    releases.splice(0).reverse().forEach((release) => release());

    await expect(fetching).resolves.toEqual(resources.map(
      (_resource, index) => new Uint8Array([index + 1]),
    ));
    expect(maximumActive).toBe(
      WORKSHOP_PREVIEW_RELEASE_DOCUMENT_FETCH_CONCURRENCY,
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

  it('preserves timeout cause and completed work without attaching document contents', async () => {
    const controller = new AbortController();
    const timeout = new Error('ReleaseDocument deadline exceeded');
    const fetchResource = vi.fn(async (input: RequestInfo | URL) => {
      const index = Number(new URL(input.toString()).pathname.slice(1, -5));
      if (index === 0) return jsonResponse(new Uint8Array([1, 2]));
      return new Promise<Response>(() => undefined);
    });
    const resources = Array.from({ length: 7 }, (_, index) => ({
      url: `https://workshop-content.example/${index}.json`, byteLength: 2,
    }));
    const port = createWorkshopPreviewRegistryResourceBytesPort({ fetch: fetchResource });
    const reading = port.fetchReleaseDocuments(resources, { signal: controller.signal });
    await vi.waitFor(() => expect(fetchResource).toHaveBeenCalledTimes(7));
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
