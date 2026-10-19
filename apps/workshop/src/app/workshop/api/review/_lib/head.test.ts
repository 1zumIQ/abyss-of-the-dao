import { describe, expect, it } from 'vitest';

import { createWorkshopReviewHeadHandler } from './head';

describe('Workshop review HEAD projection', () => {
  it('preserves a forbidden GET status and headers with an empty body', async () => {
    const body = 'Forbidden';
    const get = async (request: Request) => new Response(body, {
      status: 403,
      headers: {
        'Content-Length': String(body.length),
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
