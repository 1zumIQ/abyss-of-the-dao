import { createHash } from 'node:crypto';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import type {
  WorkshopBlobRead,
  WorkshopRegistryCurrentPointerStorePort,
} from '@daoyuan/blob/workshop';

import {
  createWorkshopRegistryCurrentPointerHttpHandlers,
  WORKSHOP_REGISTRY_CURRENT_MAXIMUM_BYTES,
} from './handlers';

const pointerUrl = 'https://daoyuan.example/workshop-static/registry/v1/current.json';

function request(method: 'GET' | 'HEAD' = 'GET', headers: HeadersInit = {}): Request {
  return new Request(pointerUrl, { method, headers });
}

function pointerRead(
  bytes: Uint8Array,
  declaredSize = bytes.byteLength,
  cancel?: (reason?: unknown) => void,
): WorkshopBlobRead<'private'> {
  return {
    metadata: {
      pathname: 'workshop-static/registry/v1/current.json',
      url: 'https://blob.example/current.json',
      contentType: 'application/json',
      contentDisposition: 'inline',
      cacheControl: 'public, max-age=0, must-revalidate',
      etag: 'provider-etag',
      size: declaredSize,
      uploadedAt: new Date('2026-07-20T00:00:00.000Z'),
    },
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.close();
      },
      cancel,
    }),
  };
}

function pointerStore(
  readFresh: WorkshopRegistryCurrentPointerStorePort['readFresh'],
): WorkshopRegistryCurrentPointerStorePort {
  return {
    readFresh,
    createIfAbsent: vi.fn(() => Promise.reject(new Error('not used'))),
    compareAndSwap: vi.fn(() => Promise.reject(new Error('not used'))),
  };
}

function enabledHandlers(
  readFresh: WorkshopRegistryCurrentPointerStorePort['readFresh'],
) {
  return createWorkshopRegistryCurrentPointerHttpHandlers({
    environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    getPointerStore: () => pointerStore(readFresh),
  });
}

function responseHeaders(response: Response): Record<string, string> {
  return Object.fromEntries(response.headers.entries());
}

describe('Workshop Registry current pointer Route Handler', () => {
  it.each([undefined, 'false', 'TRUE', '1'])(
    'returns no-store 404 before constructing a Blob port when the flag is %s',
    async (flag) => {
      const getPointerStore = vi.fn(() => {
        throw new Error('disabled route must not resolve Blob configuration');
      });
      const handlers = createWorkshopRegistryCurrentPointerHttpHandlers({
        environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: flag },
        getPointerStore,
      });

      const [getResponse, headResponse] = await Promise.all([
        handlers.get(request()),
        handlers.head(request('HEAD')),
      ]);

      expect(getResponse.status).toBe(404);
      expect(headResponse.status).toBe(404);
      expect(getPointerStore).not.toHaveBeenCalled();
      expect(getResponse.headers.get('cache-control')).toBe('no-store');
      expect(getResponse.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    },
  );

  it('returns the exact pointer bytes with a byte-derived strong ETag', async () => {
    const bytes = new TextEncoder().encode(
      '{"data":{"generation":"42","title":"目录"},"schemaVersion":1}',
    );
    const readFresh = vi.fn(async () => pointerRead(bytes));
    const response = await enabledHandlers(readFresh).get(request());
    const etag = `"${createHash('sha256').update(bytes).digest('hex')}"`;

    expect(response.status).toBe(200);
    expect(response.redirected).toBe(false);
    expect(response.headers.get('location')).toBeNull();
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
    expect(response.headers.get('etag')).toBe(etag);
    expect(response.headers.get('content-type')).toBe(
      'application/json; charset=utf-8',
    );
    expect(response.headers.get('content-length')).toBe(String(bytes.byteLength));
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=0, must-revalidate, no-transform',
    );
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe(
      'public, s-maxage=60',
    );
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(readFresh).toHaveBeenCalledWith({
      signal: expect.any(AbortSignal),
      bodyTimeoutMs: 30_000,
    });
  });

  it('returns GET representation headers on HEAD without a body', async () => {
    const bytes = new TextEncoder().encode('{"data":{},"schemaVersion":1}');
    const readFresh = vi.fn(async () => pointerRead(bytes));
    const handlers = enabledHandlers(readFresh);

    const getResponse = await handlers.get(request());
    const headResponse = await handlers.head(request('HEAD'));

    expect(headResponse.status).toBe(200);
    expect(responseHeaders(headResponse)).toEqual(responseHeaders(getResponse));
    await expect(headResponse.text()).resolves.toBe('');
    expect(headResponse.headers.get('content-length')).toBe(String(bytes.byteLength));
  });

  it.each([
    ['the exact strong tag', (etag: string) => etag],
    ['a weak equivalent', (etag: string) => `W/${etag}`],
    ['a standard validator list', (etag: string) => `"old", W/${etag}, "new"`],
    ['the wildcard', () => '*'],
  ])('returns 304 for %s', async (_label, validator) => {
    const bytes = new TextEncoder().encode('{"data":{},"schemaVersion":1}');
    const etag = `"${createHash('sha256').update(bytes).digest('hex')}"`;
    const handlers = enabledHandlers(async () => pointerRead(bytes));

    const response = await handlers.get(request('GET', {
      'If-None-Match': validator(etag),
    }));

    expect(response.status).toBe(304);
    await expect(response.text()).resolves.toBe('');
    expect(response.headers.get('etag')).toBe(etag);
    expect(response.headers.get('cache-control')).toBe(
      'public, max-age=0, must-revalidate, no-transform',
    );
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe(
      'public, s-maxage=60',
    );
  });

  it.each([
    '"prefix"',
    'W/"unterminated',
    '"other",',
    '"other", *',
  ])('ignores malformed or non-matching If-None-Match value %s', async (value) => {
    const bytes = new TextEncoder().encode('{"data":{},"schemaVersion":1}');
    const response = await enabledHandlers(async () => pointerRead(bytes)).get(
      request('GET', { 'If-None-Match': value }),
    );

    expect(response.status).toBe(200);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(bytes);
  });

  it('returns a no-store 404 when no pointer has been published', async () => {
    const response = await enabledHandlers(async () => null).get(request());

    expect(response.status).toBe(404);
    await expect(response.text()).resolves.toBe('');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('etag')).toBeNull();
  });

  it('maps an oversized pointer to a no-store 503 and cancels its stream', async () => {
    const cancel = vi.fn();
    const response = await enabledHandlers(async () => pointerRead(
      new Uint8Array([0x7b, 0x7d]),
      WORKSHOP_REGISTRY_CURRENT_MAXIMUM_BYTES + 1,
      cancel,
    )).get(request());

    expect(response.status).toBe(503);
    await expect(response.text()).resolves.toBe('');
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('retry-after')).toBe('60');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('maps Blob configuration and read failures to an empty no-store 503', async () => {
    const configurationFailure = createWorkshopRegistryCurrentPointerHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      getPointerStore: () => {
        throw new Error('invalid Blob configuration');
      },
    });
    const readFailure = enabledHandlers(async () => {
      throw new Error('provider unavailable');
    });

    for (const response of await Promise.all([
      configurationFailure.get(request()),
      readFailure.head(request('HEAD')),
    ])) {
      expect(response.status).toBe(503);
      await expect(response.text()).resolves.toBe('');
      expect(response.headers.get('cache-control')).toBe('no-store');
      expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
      expect(response.headers.get('content-type')).toBeNull();
    }
  });
});

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
});

it.each(['GET', 'HEAD'] as const)('correlates a static pointer %s failure with one sanitized report', async (method) => {
  const events: SanitizedWorkshopFailure[] = [];
  installWorkshopFailureReporter((error, context) => {
    const event = createSanitizedWorkshopFailure(error, 'cloudflare-worker', context);
    if (event) events.push(event);
    return event;
  });
  const handlers = enabledHandlers(async () => {
    throw new Error('private pointer provider detail');
  });

  const response = await (method === 'GET' ? handlers.get : handlers.head)(request(method));

  expect(events).toHaveLength(1);
  expect(events[0]).toMatchObject({
    boundary: 'http', subsystem: 'registry', operation: 'read_registry_current_pointer', method, httpStatus: 503,
  });
  expect(response.headers.get('X-Workshop-Failure-Id')).toBe(events[0]?.failureId);
  expect(response.status).toBe(503);
  expect(response.body).toBeNull();
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
  expect(response.headers.get('retry-after')).toBe('60');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(JSON.stringify({ events, headers: [...response.headers] })).not.toContain('private pointer provider detail');
});
