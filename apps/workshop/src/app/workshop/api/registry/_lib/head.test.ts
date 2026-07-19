import { describe, expect, it, jest } from '@jest/globals';

import { createWorkshopRegistryHeadHandler } from './head';

describe('Workshop Registry HEAD projection', () => {
  it.each([
    ['existing', 200],
    ['missing', 404],
    ['soft deleted', 404],
  ] as const)('preserves the GET result for %s resources without a body', async (
    resourceState,
    status,
  ) => {
    const get = jest.fn(async (request: Request) => Response.json(
      { resourceState },
      {
        status,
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
