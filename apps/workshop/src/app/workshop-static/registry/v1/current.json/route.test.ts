import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createPointerStore, readFresh } = vi.hoisted(() => ({
  createPointerStore: vi.fn(),
  readFresh: vi.fn(),
}));

vi.mock('@/platform/blob/server/vercel-blob-adapter', () => ({
  createVercelRegistryCurrentPointerStore: createPointerStore,
}));

import * as routeContract from './route';

const pointerBytes = new TextEncoder().encode(
  '{"data":{"generation":"42"},"schemaVersion":1}',
);

function pointerRead() {
  return {
    metadata: {
      pathname: 'workshop-static/registry/v1/current.json',
      url: 'https://blob.example/current.json',
      contentType: 'application/json',
      contentDisposition: 'inline',
      cacheControl: 'public, max-age=0, must-revalidate',
      etag: 'provider-etag',
      size: pointerBytes.byteLength,
      uploadedAt: new Date('2026-07-27T00:00:00.000Z'),
    },
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(pointerBytes);
        controller.close();
      },
    }),
  };
}

describe('Workshop Registry current pointer route wiring', () => {
  beforeEach(() => {
    vi.resetModules();
    readFresh.mockReset();
    readFresh.mockImplementation(async () => pointerRead());
    createPointerStore.mockReset();
    createPointerStore.mockReturnValue({
      readFresh,
      createIfAbsent: vi.fn(),
      compareAndSwap: vi.fn(),
    });
  });

  it('declares the production Route Handler runtime contract', () => {
    expect(routeContract.runtime).toBe('nodejs');
    expect(routeContract.dynamic).toBe('force-dynamic');
    expect(routeContract.GET).toEqual(expect.any(Function));
    expect(routeContract.HEAD).toEqual(expect.any(Function));
  });

  it('does not resolve private Blob configuration while the zone is disabled', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'false');
    const currentPointerRoute = await import('./route');

    const [getResponse, headResponse] = await Promise.all([
      currentPointerRoute.GET(new Request(
        'https://daoyuan.example/workshop-static/registry/v1/current.json',
      )),
      currentPointerRoute.HEAD(new Request(
        'https://daoyuan.example/workshop-static/registry/v1/current.json',
        { method: 'HEAD' },
      )),
    ]);

    expect(getResponse.status).toBe(404);
    expect(headResponse.status).toBe(404);
    expect(createPointerStore).not.toHaveBeenCalled();
    expect(readFresh).not.toHaveBeenCalled();
  });

  it('lazily shares one private pointer adapter across GET and HEAD', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    const currentPointerRoute = await import('./route');
    expect(createPointerStore).not.toHaveBeenCalled();

    const getResponse = await currentPointerRoute.GET(new Request(
      'https://daoyuan.example/workshop-static/registry/v1/current.json',
    ));
    const headResponse = await currentPointerRoute.HEAD(new Request(
      'https://daoyuan.example/workshop-static/registry/v1/current.json',
      { method: 'HEAD' },
    ));

    expect(currentPointerRoute.runtime).toBe('nodejs');
    expect(currentPointerRoute.dynamic).toBe('force-dynamic');
    expect(createPointerStore).toHaveBeenCalledOnce();
    expect(readFresh).toHaveBeenCalledTimes(2);
    expect(getResponse.status).toBe(200);
    expect(new Uint8Array(await getResponse.arrayBuffer())).toEqual(pointerBytes);
    expect(headResponse.status).toBe(200);
    expect(headResponse.body).toBeNull();
    expect(Object.fromEntries(headResponse.headers.entries())).toEqual(
      Object.fromEntries(getResponse.headers.entries()),
    );
  });
});
