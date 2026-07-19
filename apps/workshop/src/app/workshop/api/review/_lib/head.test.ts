import { describe, expect, it } from '@jest/globals';

import { createWorkshopReviewHeadHandler } from './head';

describe('Workshop review HEAD projection', () => {
  it.each([
    ['success', 200],
    ['not found', 404],
    ['forbidden', 403],
  ] as const)('preserves %s GET status and headers with an empty body', async (_label, status) => {
    const get = async (request: Request) => new Response(`body:${status}`, {
      status,
      headers: {
        'Content-Length': String(`body:${status}`.length),
        'Content-Type': 'text/plain; charset=utf-8',
        'X-Review-Method': request.method,
      },
    });
    const head = createWorkshopReviewHeadHandler(get);
    const request = new Request('https://example.test/workshop/api/review/raw', {
      method: 'HEAD',
    });

    const getResponse = await get(new Request(request, { method: 'GET' }));
    const headResponse = await head(request);

    expect(headResponse.status).toBe(getResponse.status);
    expect(Object.fromEntries(headResponse.headers)).toEqual(
      Object.fromEntries(getResponse.headers),
    );
    expect(headResponse.headers.get('x-review-method')).toBe('GET');
    await expect(headResponse.text()).resolves.toBe('');
  });
});
