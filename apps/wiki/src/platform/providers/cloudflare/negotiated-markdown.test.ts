import { describe, expect, it, vi } from 'vitest';

import { serveNegotiatedMarkdown } from './negotiated-markdown';

const ORIGIN = 'https://wiki.example';
const workshopEntry = '0198c0de-0000-7000-8000-000000000001';

/** Serves `path` and returns the URL the Markdown handler was asked for, or null when HTML is left to the framework. */
async function negotiate(path: string, init: RequestInit = {}) {
  const dispatch = vi.fn(async (_request: Request) => new Response('# Entry', { headers: { Vary: 'Cookie' } }));
  const response = await serveNegotiatedMarkdown(
    new Request(`${ORIGIN}${path}`, { headers: { accept: 'text/markdown' }, ...init }), dispatch,
  );
  return { response, target: dispatch.mock.calls[0]?.[0].url.slice(ORIGIN.length) ?? null };
}

describe('negotiated Markdown', () => {
  it.each([
    ['/v54/characters/Lin?source=agent', '/md/negotiated/v54/characters/Lin?source=agent'],
    ['/v54/characters/%E8%8B%8F%E8%BE%B0', '/md/negotiated/v54/characters/%E8%8B%8F%E8%BE%B0'],
    ['/v54/characters/a%2Fb', '/md/negotiated/v54/characters/a%2Fb'],
    [`/lore/workshop/${workshopEntry}`, `/md/negotiated/lore/workshop/${workshopEntry}`],
    ['/', '/llms.txt'],
  ])('serves %s from its Markdown handler, which varies by Accept', async (path, target) => {
    const { response, target: asked } = await negotiate(path);
    expect(asked).toBe(target);
    expect(response?.headers.get('vary')).toBe('Cookie, Accept');
  });

  it.each([
    ['asks for HTML', '/v54/characters/Lin', { headers: { accept: 'text/html' } }],
    ['is RSC transport', '/v54/characters/Lin', { headers: { accept: 'text/markdown', RSC: '1' } }],
    ['is not a read', '/v54/characters/Lin', { method: 'POST' }],
    // The framework redirects the first two spellings to the plain address and answers the third with HTML.
    ['repeats a slash', '/v54//characters/Lin', {}],
    ['ends in a slash', '/v54/characters/Lin/', {}],
    ['encodes a route segment', '/v54/%63haracters/Lin', {}],
  ])('leaves a request to the framework when it %s', async (_case, path, init) => {
    expect(await negotiate(path, init)).toEqual({ response: null, target: null });
  });
});
