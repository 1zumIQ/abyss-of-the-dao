import { describe, expect, it, vi } from 'vitest';

import { createWorkshopRegistryHeadHandler } from './head';

describe('Workshop Registry HEAD projection', () => {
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
    const head = createWorkshopRegistryHeadHandler(get);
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
});
