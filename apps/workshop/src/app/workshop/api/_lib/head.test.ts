import { describe, expect, it, vi } from 'vitest';

import { createWorkshopHeadHandler } from './head';

describe('Workshop HEAD projection', () => {
  it('preserves a non-success GET result and request identity without a body', async () => {
    const get = vi.fn(async (request: Request) => Response.json(
      { code: 'NOT_FOUND' },
      {
        status: 404,
        headers: {
          'Cache-Control': 'private, no-store',
          'X-Registry-Visibility-Check': request.headers.get('x-test-check') ?? '',
        },
      },
    ));
    const head = createWorkshopHeadHandler(get);
    const url = 'https://daoyuan.example/workshop/api/registry/packages/dlc%3Adaoyuan.core';
    const headers = { 'X-Test-Check': 'performed' };

    const getResponse = await get(new Request(url, { headers }));
    const headResponse = await head(new Request(url, {
      method: 'HEAD',
      headers,
    }));

    expect(headResponse.status).toBe(getResponse.status);
    expect(Object.fromEntries(headResponse.headers)).toEqual(
      Object.fromEntries(getResponse.headers),
    );
    await expect(headResponse.text()).resolves.toBe('');
    expect(get.mock.calls.map(([request]) => ({
      method: request.method,
      url: request.url,
    }))).toEqual([
      { method: 'GET', url },
      { method: 'GET', url },
    ]);
  });

  it('accepts the tracking Proxy the framework hands a route handler', async () => {
    const request = new Request('https://daoyuan.example/workshop/api/review/submissions/one/readme', {
      method: 'HEAD',
      headers: { 'X-Test-Check': 'performed' },
    });
    const tracked = new Proxy(request, {
      get: (target, key) => {
        const value: unknown = Reflect.get(target, key, target);
        return typeof value === 'function' ? value.bind(target) as unknown : value;
      },
    });
    const head = createWorkshopHeadHandler(async (value: Request) => new Response('body', {
      status: 403,
      headers: { 'X-Seen': `${value.method} ${value.headers.get('x-test-check')}` },
    }));

    const response = await head(tracked);

    expect(response.status).toBe(403);
    expect(response.headers.get('x-seen')).toBe('GET performed');
    await expect(response.text()).resolves.toBe('');
  });
});
