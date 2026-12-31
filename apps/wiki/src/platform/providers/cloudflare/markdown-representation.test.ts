import { afterEach, describe, expect, it, vi } from 'vitest';

import { serveMarkdownRepresentation } from './markdown-representation';

const ORIGIN = 'https://wiki.example';
const workshopEntry = '0198c0de-0000-7000-8000-000000000001';
const MARKDOWN = { accept: 'text/markdown' };

const document = () => new Response('# Entry', { headers: { 'Content-Type': 'text/markdown', ETag: '"one"', Vary: 'Cookie' } });
const page = () => new Response('<html>', { headers: { 'Content-Type': 'text/html; charset=utf-8', Link: '</font.woff2>; rel="preload"' } });

/** Serves `path` over a framework that answers with `answer`, and says which request the framework saw. */
async function serve(path: string, init: RequestInit = {}, answer: () => Response = document) {
  const dispatch = vi.fn(async (_request: Request) => answer());
  const response = await serveMarkdownRepresentation(new Request(`${ORIGIN}${path}`, init), dispatch);
  const asked = dispatch.mock.calls[0]![0];
  return { response, asked: { method: asked.method, path: asked.url.slice(ORIGIN.length), headers: asked.headers } };
}

afterEach(() => vi.unstubAllEnvs());

describe('Markdown representation', () => {
  it.each([
    ['/v54/characters/Lin?source=agent', '/md/v54/characters/Lin?source=agent'],
    ['/zh/v54/characters/Lin', '/md/v54/characters/Lin'],
    ['/v54/characters/%E8%8B%8F%E8%BE%B0', '/md/v54/characters/%E8%8B%8F%E8%BE%B0'],
    ['/v54/characters/a%2Fb', '/md/v54/characters/a%2Fb'],
    ['/zh/v54/lore', '/md/v54/lore'],
    [`/vws/lore/${workshopEntry}`, `/md/vws/lore/${workshopEntry}`],
    ['/zh', '/llms.txt'],
  ])('answers %s from the document a direct read opens, varying by Accept as well', async (path, target) => {
    const { response, asked } = await serve(path, { headers: MARKDOWN });
    expect(asked.path).toBe(target);
    expect(await response.text()).toBe('# Entry');
    expect(response.headers.get('vary')).toBe('Cookie, Accept');
  });

  it.each([
    ['is RSC transport', '/v54/characters/Lin', { headers: { ...MARKDOWN, RSC: '1' } }],
    ['is not a read', '/v54/characters/Lin', { headers: MARKDOWN, method: 'POST' }],
    ['accepts anything', '/v54/characters/Lin', { headers: { accept: '*/*' } }],
    ['names a page without a document', '/changelog', { headers: MARKDOWN }],
    ['is an embed', '/embed/v54/characters/Lin', { headers: MARKDOWN }],
    ['is Modal transport', '/modal/v54/characters/Lin', { headers: MARKDOWN }],
    ['is an API read', '/api/v1/catalog/agent/search', { headers: MARKDOWN }],
    // The framework redirects the first two spellings to the plain address and answers the third with HTML.
    ['repeats a slash', '/v54//characters/Lin', { headers: MARKDOWN }],
    ['ends in a slash', '/v54/characters/Lin/', { headers: MARKDOWN }],
    ['encodes a route segment', '/v54/%63haracters/Lin', { headers: MARKDOWN }],
  ])('leaves a request to the framework when it %s', async (_case, path, init) => {
    expect((await serve(path, init, page)).asked.path).toBe(path);
  });

  it('negotiates nothing and names no document while agent-friendly publishing is off', async () => {
    vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'false');
    const { response, asked } = await serve('/v54/characters/Lin', { headers: MARKDOWN }, page);
    expect(asked.path).toBe('/v54/characters/Lin');
    expect(response.headers.get('link')).toBe('</font.woff2>; rel="preload"');
  });

  it.each(['GET', 'HEAD'])('names the document of an HTML page beside its own links for %s', async (method) => {
    const { response, asked } = await serve('/zh/v54/characters/Lin', { method, headers: { accept: 'text/html' } }, page);
    expect(asked).toMatchObject({ method, path: '/zh/v54/characters/Lin' });
    expect(response.headers.get('link')).toBe([
      '</font.woff2>; rel="preload"',
      '</md/v54/characters/Lin>; rel="alternate"; type="text/markdown"',
      '</llms.txt>; rel="help"; type="text/plain"',
    ].join(', '));
  });

  it('names no document of a page that was not found', async () => {
    const { response } = await serve('/v54/characters/Nobody', {}, () => (
      new Response('<html>', { status: 404, headers: { 'Content-Type': 'text/html' } })
    ));
    expect(response.headers.get('link')).toBeNull();
  });

  it.each([
    ['/md/v54/characters/Lin', {}],
    ['/api/internal/builtin/sitemap.md', {}],
    ['/v54/characters/Lin', MARKDOWN],
  ])('answers HEAD %s with the headers of the stored document and no body', async (path, headers) => {
    const { response, asked } = await serve(path, { method: 'HEAD', headers: { ...headers, 'if-none-match': '"one"' } });
    expect(asked.method).toBe('GET');
    expect(asked.headers.get('if-none-match')).toBe('"one"');
    expect(response.headers.get('etag')).toBe('"one"');
    expect(await response.text()).toBe('');
  });

  it.each([
    ['/zh/v54/characters/Alias', '/zh/v54/characters/Lin'],
    ['/v54/characters/Alias', '/v54/characters/Lin'],
    ['/md/v54/characters/Alias', '/md/v54/characters/Lin'],
  ])('redirects an alias at %s within the address space it was asked in', async (path, location) => {
    const { response } = await serve(path, { headers: MARKDOWN }, () => (
      new Response(null, { status: 307, headers: { Location: '/md/v54/characters/Lin' } })
    ));
    expect(response.headers.get('location')).toBe(location);
  });
});
