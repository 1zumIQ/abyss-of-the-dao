import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopAuthenticatedResourceReadError,
  readWorkshopAuthenticatedExactResourceBytes,
} from './authenticated-resource-reader';

function exactResponse(
  bytes: Uint8Array,
  mediaType = 'application/json',
  headers: HeadersInit = {},
): Response {
  return new Response(Uint8Array.from(bytes).buffer, {
    status: 200,
    headers: {
      'Content-Type': mediaType,
      'Content-Length': String(bytes.byteLength),
      ...headers,
    },
  });
}

describe('authenticated exact-byte Registry resource reader', () => {
  it.each([
    'http://workshop-content.example/release.json',
    'https://user@workshop-content.example/release.json',
    'https://workshop-content.example/release.json?generation=2',
    'https://workshop-content.example/release.json#content',
  ])('rejects unauthenticated URL %s before network I/O', async (url) => {
    const fetchResource = vi.fn();
    await expect(readWorkshopAuthenticatedExactResourceBytes({
      url,
      byteLength: 1,
    }, {
      fetch: fetchResource,
      signal: new AbortController().signal,
    })).rejects.toBeInstanceOf(WorkshopAuthenticatedResourceReadError);
    expect(fetchResource).not.toHaveBeenCalled();
  });

  it('omits credentials and accepts exact JSON bytes', async () => {
    const bytes = new Uint8Array([1, 2, 3]);
    const fetchResource = vi.fn(async () => exactResponse(bytes));
    const controller = new AbortController();
    await expect(readWorkshopAuthenticatedExactResourceBytes({
      url: 'https://workshop-content.example/resource',
      byteLength: bytes.byteLength,
    }, {
      fetch: fetchResource,
      signal: controller.signal,
    })).resolves.toEqual(bytes);
    expect(fetchResource).toHaveBeenCalledWith(
      'https://workshop-content.example/resource',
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

  it('uses decoded length when transport Content-Length is compressed', async () => {
    const decoded = new Uint8Array([1, 2, 3, 4]);
    await expect(readWorkshopAuthenticatedExactResourceBytes({
      url: 'https://workshop-content.example/release.json',
      byteLength: decoded.byteLength,
    }, {
      fetch: async () => exactResponse(decoded, 'application/json', {
        'Content-Encoding': 'br',
        'Content-Length': '2',
      }),
      signal: new AbortController().signal,
    })).resolves.toEqual(decoded);
  });

  it.each([
    exactResponse(
      new Uint8Array([1, 2]),
      'text/plain',
    ),
    exactResponse(
      new Uint8Array([1, 2]),
      'application/json',
      { 'Content-Length': '3' },
    ),
    exactResponse(
      new Uint8Array([1]),
      'application/json',
      { 'Content-Length': '2' },
    ),
    exactResponse(
      new Uint8Array([1, 2, 3]),
      'application/json',
      { 'Content-Length': '2' },
    ),
    exactResponse(
      new Uint8Array([1, 2]),
      'application/json',
      { 'Content-Length': '02' },
    ),
  ])('rejects content type and exact-length mismatches', async (response) => {
    await expect(readWorkshopAuthenticatedExactResourceBytes({
      url: 'https://workshop-content.example/release.json',
      byteLength: 2,
    }, {
      fetch: async () => response.clone(),
      signal: new AbortController().signal,
    })).rejects.toBeInstanceOf(WorkshopAuthenticatedResourceReadError);
  });

  it('cancels a rejected representation body without awaiting cleanup', async () => {
    const cancelled = vi.fn(() => new Promise<void>(() => undefined));
    const response = new Response(new ReadableStream<Uint8Array>({
      pull() {
        return new Promise<void>(() => undefined);
      },
      cancel: cancelled,
    }), {
      status: 200,
      headers: { 'Content-Type': 'text/plain' },
    });

    await expect(readWorkshopAuthenticatedExactResourceBytes({
      url: 'https://workshop-content.example/release.json',
      byteLength: 2,
    }, {
      fetch: async () => response,
      signal: new AbortController().signal,
    })).rejects.toBeInstanceOf(WorkshopAuthenticatedResourceReadError);
    expect(cancelled).toHaveBeenCalled();
  });

  it('does not await hostile cancellation when preserving an abort reason', async () => {
    const cancelled = vi.fn();
    const response = new Response(new ReadableStream<Uint8Array>({
      pull() {
        return new Promise<void>(() => undefined);
      },
      cancel() {
        cancelled();
        return new Promise<void>(() => undefined);
      },
    }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
    const controller = new AbortController();
    const reason = new DOMException('superseded', 'AbortError');
    const reading = readWorkshopAuthenticatedExactResourceBytes({
      url: 'https://workshop-content.example/release.json',
      byteLength: 2,
    }, {
      fetch: async () => response,
      signal: controller.signal,
    });

    await Promise.resolve();
    controller.abort(reason);
    await expect(reading).rejects.toBe(reason);
    expect(cancelled).toHaveBeenCalled();
  });
});
