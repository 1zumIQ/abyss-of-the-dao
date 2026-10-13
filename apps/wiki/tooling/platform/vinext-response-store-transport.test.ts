// @vitest-environment node

import { createVinextResponseStoreHandler } from '@vinext/cloudflare/cache/response-store-adapter.worker';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const origin = vi.hoisted(() => ({ render: vi.fn<(request: Request) => Promise<Response>>() }));
vi.mock('vinext/server/request-stage', () => ({
  loadVinextRequestStage: async () => ({
    handleRequestStage: (
      request: Request, _env: unknown, _context: unknown,
      dispatch: (request: Request, props: object, options: object) => Promise<Response>,
    ) => dispatch(request, { kind: 'app-route-handler' }, { cache: 'shared' }),
  }),
}));
vi.mock('vinext/server/response-stage', () => ({
  loadVinextResponseStage: async () => ({ handleResponseStage: (request: Request) => origin.render(request) }),
}));

function fixture() {
  const entries = new Map<string, Response>();
  const unused = async (): Promise<never> => { throw new Error('Unexpected mutation'); };
  const store = {
    fetch: vi.fn(async (request: Request) => entries.get(request.url)?.clone()
      ?? new Response(null, { status: 404, headers: { 'X-Workers-Response-Store': 'MISS' } })),
    put: vi.fn(async (request: Request, response: Response) => {
      entries.set(request.url, response.clone());
      return { backingStoreUpdated: true, edgePurgeAccepted: true };
    }),
    refresh: unused, invalidate: unused, purge: unused, getTagExpiration: unused,
  };
  const handler = createVinextResponseStoreHandler(store);
  const environment = {} as Parameters<typeof handler.fetch>[1];
  const context = { waitUntil() {}, passThroughOnException() {} };
  const fetch = (headers?: HeadersInit, query = '') => handler.fetch(
    new Request(`https://wiki.example/public.json${query}`, { headers }), environment, context,
  );
  return { fetch, store };
}

beforeEach(() => {
  origin.render.mockReset();
  origin.render.mockImplementation(async request => new Response(new URL(request.url).search || 'complete', {
    headers: {
      'Cache-Control': 'public, max-age=0, must-revalidate, no-transform',
      'Cloudflare-CDN-Cache-Control': 'public, max-age=60',
      ETag: '"complete"',
    },
  }));
});

describe('Workers Response Store transport', () => {
  it('reuses a complete response and keeps query variants separate', async () => {
    const { fetch } = fixture();
    expect((await fetch(undefined, '?page=1')).headers.get('X-Vinext-Cache')).toBe('MISS');
    const hit = await fetch(undefined, '?page=1');
    expect(hit.headers.get('X-Vinext-Cache')).toBe('HIT');
    expect(hit.headers.get('Cloudflare-CDN-Cache-Control')).toBeNull();
    expect(await hit.text()).toBe('?page=1');
    expect(await (await fetch(undefined, '?page=2')).text()).toBe('?page=2');
    expect(origin.render).toHaveBeenCalledTimes(2);
  });

  it.each(['If-None-Match', 'If-Modified-Since', 'If-Match', 'If-Unmodified-Since', 'Range', 'If-Range'])(
    'sends %s to the origin even when a complete response is cached', async header => {
      const { fetch, store } = fixture();
      await fetch();
      origin.render.mockImplementationOnce(async request => {
        expect(request.headers.get(header)).toBe('condition');
        return new Response(header === 'Range' ? 'part' : null, {
          status: header === 'Range' ? 206 : 304,
          headers: { ETag: '"complete"', 'Cache-Control': 'no-store, no-transform' },
        });
      });
      const response = await fetch({ [header]: 'condition' });
      expect(response.status).toBe(header === 'Range' ? 206 : 304);
      expect(response.headers.get('X-Vinext-Cache')).toBe('BYPASS');
      expect(response.headers.get('ETag')).toBe('"complete"');
      expect(response.headers.get('Cache-Control')).toContain('no-transform');
      expect(store.fetch).toHaveBeenCalledOnce();
      expect(store.put).toHaveBeenCalledOnce();
      expect(await (await fetch()).text()).toBe('complete');
    },
  );

  it.each([206, 304])('does not store a standalone %i response under a full representation key', async status => {
    const { fetch, store } = fixture();
    origin.render.mockResolvedValueOnce(new Response(status === 206 ? 'part' : null, {
      status, headers: { 'Cloudflare-CDN-Cache-Control': 'public, max-age=60' },
    }));
    expect((await fetch()).headers.get('X-Vinext-Cache')).toBe('BYPASS');
    expect(store.put).not.toHaveBeenCalled();
    expect(await (await fetch()).text()).toBe('complete');
  });
});
