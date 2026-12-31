import { deferred } from '../../testing/deferred';
import { describe, expect, it, vi } from 'vitest';
import { runPromise } from '@daoyuan/effect-kit/run';
import { makeTestRunner } from '@daoyuan/effect-kit/testing';

import {
  WorkshopAuthenticatedResourceReadError,
  readAuthenticatedExactResource,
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
        signal: expect.any(AbortSignal),
        headers: { Accept: 'application/json' },
      },
    );
  });

  it('keeps the same transfer alive when one overlapping caller cancels', async () => {
    const resource = { url: 'https://workshop-content.example/resource', byteLength: 2 };
    const response = deferred<Response>();
    const fetch = vi.fn(async (_url: RequestInfo | URL, _init?: RequestInit) => response.promise);
    const first = new AbortController();
    const reading = readWorkshopAuthenticatedExactResourceBytes(resource, { fetch, signal: first.signal });
    const shared = readWorkshopAuthenticatedExactResourceBytes(resource, { fetch, signal: new AbortController().signal });
    first.abort();
    await expect(reading).rejects.toBe(first.signal.reason);
    expect(fetch.mock.calls[0]?.[1]?.signal?.aborted).toBe(false);
    const bytes = new Uint8Array([1, 2]);
    response.resolve(exactResponse(bytes));
    await expect(shared).resolves.toEqual(bytes);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it('opens a new transfer for a retry once the shared one may have stalled', async () => {
    const resource = { url: 'https://workshop-content.example/resource', byteLength: 2 };
    const clock = makeTestRunner();
    try {
      const fetch = vi.fn<(url: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
        .mockImplementationOnce(() => new Promise(() => undefined))
        .mockImplementation(async () => exactResponse(new Uint8Array([1, 2])));
      const read = (signal?: AbortSignal) => runPromise(readAuthenticatedExactResource(resource, { fetch }), { runner: clock.runner, signal });
      const holding = new AbortController();
      const held = expect(read(holding.signal)).rejects.toBeInstanceOf(DOMException);
      await vi.waitFor(() => expect(fetch).toHaveBeenCalledOnce());
      await clock.advance(30_000);
      await expect(read()).resolves.toEqual(new Uint8Array([1, 2]));
      holding.abort();
      await held;
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally { await clock.dispose(); }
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

  it('reads a cross-origin body whose hidden encoding explains its shorter declared length', async () => {
    const decoded = new Uint8Array([1, 2, 3, 4]);
    // CORS hides Content-Encoding, so the reader sees only the compressed length.
    const crossOrigin = () => Object.defineProperty(
      exactResponse(decoded, 'application/json', { 'Content-Length': '2' }), 'type', { value: 'cors' },
    );
    const read = (byteLength: number) => readWorkshopAuthenticatedExactResourceBytes({
      url: 'https://workshop-content.example/release.json', byteLength,
    }, { fetch: async () => crossOrigin(), signal: new AbortController().signal });

    await expect(read(4)).resolves.toEqual(decoded);
    // The received length still decides.
    await expect(read(3)).rejects.toBeInstanceOf(WorkshopAuthenticatedResourceReadError);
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

  it.each([
    // The response declared the signed length, so a shorter body was cut off in transfer.
    [1, 'response-interrupted'], [3, 'byte-length'],
  ] as const)('reports actual decoded bytes when a %s-byte body violates the authenticated length', async (length, reason) => {
    await expect(readWorkshopAuthenticatedExactResourceBytes({
      url: 'https://workshop-content.example/release.json',
      byteLength: 2,
    }, {
      fetch: async () => exactResponse(new Uint8Array(length), 'application/json', {
        'Content-Length': '2',
      }),
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      reason, stage: 'body', diagnostic: { expectedBytes: 2, receivedBytes: length },
    });
  });

  it.each(['3', '02', '9007199254740992'])('reports only a valid declared length for rejected Content-Length %s', async (length) => {
    const failure = await readWorkshopAuthenticatedExactResourceBytes({
      url: 'https://workshop-content.example/release.json', byteLength: 2,
    }, {
      fetch: async () => exactResponse(new Uint8Array([1, 2]), 'application/json', {
        'Content-Length': length,
      }),
      signal: new AbortController().signal,
    }).catch((error: unknown) => error);
    expect(failure).toMatchObject({
      reason: 'content-length', stage: 'response', diagnostic: { expectedBytes: 2 },
    });
    if (length === '3') expect(failure).toMatchObject({ diagnostic: { declaredBytes: 3 } });
    else expect((failure as WorkshopAuthenticatedResourceReadError).diagnostic).not.toHaveProperty('declaredBytes');
  });

  it('reports HTTP rejection without claiming any body bytes were read', async () => {
    await expect(readWorkshopAuthenticatedExactResourceBytes({
      url: 'https://workshop-content.example/release.json', byteLength: 128,
    }, {
      fetch: async () => new Response('unavailable', { status: 503 }),
      signal: new AbortController().signal,
    })).rejects.toMatchObject({
      reason: 'http-status', stage: 'response', diagnostic: { expectedBytes: 128, httpStatus: 503 },
    });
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
