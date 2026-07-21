import { describe, expect, it, vi } from 'vitest';

import {
  REGISTRY_PREVIEW_MAX_RELEASES,
  RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
} from '@/modules/registry/domain';

import { createWorkshopPreviewRegistryResourceBytesPort } from './authenticated-registry-fetch';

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

describe('authenticated Workshop Registry resource fetch', () => {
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
    }], { signal })).rejects.toThrow();
    await expect(port.fetchReleaseDocuments(Array.from(
      { length: REGISTRY_PREVIEW_MAX_RELEASES + 1 },
      (_, index) => ({
        url: `https://workshop-content.example/${index}.json`,
        byteLength: 1,
      }),
    ), { signal })).rejects.toThrow();
    await expect(port.fetchReleaseDocuments([0, 1, 2].map((index) => ({
      url: `https://workshop-content.example/${index}.json`,
      byteLength: RELEASE_DOCUMENT_MAX_CANONICAL_BYTES,
    })), { signal })).rejects.toThrow();
    expect(fetchResource).not.toHaveBeenCalled();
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
    }], { signal: new AbortController().signal })).rejects.toThrow();

    const invalidDecodedBodyPort = createWorkshopPreviewRegistryResourceBytesPort({
      fetch: async () => jsonResponse(new Uint8Array([1, 2, 3]), {
        'Content-Encoding': 'br',
        'Content-Length': '2',
      }),
    });
    await expect(invalidDecodedBodyPort.fetchReleaseDocuments([{
      url: 'https://workshop-content.example/release-document.json',
      byteLength: decoded.byteLength,
    }], { signal: new AbortController().signal })).rejects.toThrow();
  });

  it.each([
    new Response('redirect', { status: 302, headers: { Location: 'https://other.example/' } }),
    jsonResponse(new Uint8Array([1, 2]), { 'Content-Type': 'text/plain' }),
    jsonResponse(new Uint8Array([1, 2]), { 'Content-Length': '3' }),
    jsonResponse(new Uint8Array([1, 2, 3])),
  ])('rejects an invalid HTTP representation', async (response) => {
    const port = createWorkshopPreviewRegistryResourceBytesPort({
      fetch: async () => response.clone(),
    });
    await expect(port.fetchReleaseDocuments([{
      url: 'https://workshop-content.example/release-document.json',
      byteLength: 2,
    }], { signal: new AbortController().signal })).rejects.toThrow();
  });
});
