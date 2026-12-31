// @vitest-environment node

import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { characterPath } from '@daoyuan/content/character/routes';
import { displayFortuneName } from '@daoyuan/content/fortune/domain';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import { readWikiAgentKnowledge, searchWikiAgentKnowledge } from '@daoyuan/publishing/agent-knowledge/client';
import { GET as search } from '@/app/api/v2/catalog/agent/search/route';
import { loadPublishedVersionKeys, wikiCatalogSource } from '@/platform/catalog';
import { serveMarkdownRepresentation } from '@/platform/providers/cloudflare/markdown-representation';
import { appRouter, matchAppRoute, type AppRoute } from '../../../node_modules/vinext/dist/routing/app-router.js';

vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));

const SITE = 'https://dao.example.com';
const VERSION = 'v56';
let routes: AppRoute[];

beforeAll(async () => {
  vi.stubEnv('NEXT_PUBLIC_SITE_URL', SITE);
  routes = await appRouter(fileURLToPath(new URL('..', import.meta.url)));
}, 60_000);

/** Answers a request as the Worker does: representation first, then vinext's own route match and the real handler. */
function answerDocument(asked: Request): Promise<Response> {
  return serveMarkdownRepresentation(asked, async (request) => {
    const match = matchAppRoute(new URL(request.url).pathname, routes);
    const file = match?.route.routePath;
    if (!file) throw new Error(`${request.url} is no document`);
    const params = Object.fromEntries(Object.entries(match.params).map(([name, value]) => [name, decodeURIComponent(String(value))]));
    const { GET } = await import(/* @vite-ignore */ file) as { GET: (request: Request, context: unknown) => Promise<Response> };
    return GET(request, { params: Promise.resolve(params) });
  });
}

async function open(address: string, headers?: HeadersInit) {
  const response = await answerDocument(new Request(new URL(address, SITE), { headers }));
  expect(response.headers.get('content-type')).toContain('text/markdown');
  return { response, body: await response.text() };
}

/** The addresses a document links, in order. Its own canonical citation is text, not a link. */
const links = (markdown: string) => [...markdown.matchAll(/\]\((?<url>https:\/\/[^)]+)\)/gu)].map(({ groups }) => groups!.url!);
/** A link's path with each character decoded, so spellings of one address compare equal. */
const decoded = (path: string) => decodeURIComponent(path);
const path = (url: string) => url.slice(SITE.length);

describe('a reader that only follows Markdown links', () => {
  it('starts at the root and finds every published edition', async () => {
    const { body } = await open('/md');
    const versions = await loadPublishedVersionKeys();
    expect(links(body).map(path)).toEqual([
      ...[...versions].reverse().map((version) => `/md/${version}`), '/llms.txt', '/sitemap.md',
    ]);
  });

  it('reaches every character, Lore entry and fortune of an edition from its directory, on Markdown alone', async () => {
    const [characters, lore, fortunes] = await Promise.all([
      wikiCatalogSource.loadDatasetIndex(VERSION),
      wikiCatalogSource.loadLoreIndex(VERSION),
      wikiCatalogSource.loadFortuneIndex(VERSION),
    ]);
    const isDirectory = (url: string) => new RegExp(`^/md/${VERSION}(?:/characters|/lore(?:/[^/]+)?|/fortunes(?:/[^/]+)?)?$`, 'u').test(path(url));
    const directories = new Map<string, string>();
    const listed = new Set<string>();
    const pending = [`${SITE}/md/${VERSION}`];
    while (pending.length > 0) {
      const url = pending.pop()!;
      if (directories.has(url)) continue;
      const { body } = await open(url);
      directories.set(url, body);
      for (const link of links(body)) {
        if (isDirectory(link)) pending.push(link);
        else if (path(link) !== '/md') listed.add(decoded(path(link)));
      }
    }

    expect([...listed].sort()).toEqual([
      ...characters.characters.map(({ name }) => decoded(`/md${characterPath(VERSION, name)}`)),
      ...lore.entries.map((entry) => decoded(`/md${loreEntryPath(VERSION, entry)}`)),
    ].sort());
    const read = [...directories.values()].join('\n');
    for (const { name } of fortunes.fortunes) expect(read).toContain(`## ${displayFortuneName(name)}\n`);
  });

  it('opens a character, follows a term of its text and returns to the directory of that term', async () => {
    const character = await open(`/md${characterPath(VERSION, '林若悠')}`);
    const term = links(character.body).find((url) => path(url).startsWith(`/md/${VERSION}/lore/`))!;
    const entry = await open(term);
    const category = term.slice(0, term.lastIndexOf('/'));
    expect(links(entry.body)).toContain(category);
    expect(links((await open(category)).body)).toContain(term);
  });

  it('gets a Lore entry whose title holds a slash from its localized page address', async () => {
    const { entries } = await wikiCatalogSource.loadLoreIndex(VERSION);
    const entry = entries.find(({ title }) => title.includes('/'))!;
    const page = loreEntryPath(VERSION, entry);
    expect(page).toContain('~2F');

    const negotiated = await open(`/zh${page}`, { accept: 'text/markdown' });
    expect(negotiated.body).toContain(`# ${entry.title}\n`);
    expect(negotiated.response.headers.get('vary')).toBe('Accept');
    expect(negotiated.response.headers.get('link')).toBe(`<${SITE}${page}>; rel="canonical"`);
    expect(negotiated.body).toBe((await open(`/md${page}`)).body);
  });
});

describe('a reader that searches first', () => {
  it('pages through real results, reads one and cites its page', async () => {
    const answer = async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      return new URL(request.url).pathname.startsWith('/api/') ? search(request) : answerDocument(request);
    };
    const query = { query: '境界', scope: 'lore', version: VERSION, limit: 2 };
    const first = (await searchWikiAgentKnowledge(query, { origin: SITE, fetch: answer })).data;
    expect(first.total).toBeGreaterThan(2);
    const second = (await searchWikiAgentKnowledge({ ...query, cursor: first.nextCursor! }, { origin: SITE, fetch: answer })).data;
    const seen = first.results.map(({ canonicalPath }) => canonicalPath);
    expect(seen).not.toContain(second.results[0]!.canonicalPath);

    const { canonicalPath, title } = second.results[0]!;
    const { data } = await readWikiAgentKnowledge({ canonicalPath }, { origin: SITE, fetch: answer });
    expect(data.canonicalPath).toBe(canonicalPath);
    expect(data.markdown).toContain(`# ${title}\n`);
    expect(data.markdown).toContain(`canonical: "${SITE}${canonicalPath}"`);
  });

  it('is refused a source that search does not cover, before any request', async () => {
    const fetch = vi.fn();
    for (const canonicalPath of [`/${VERSION}/fortunes`, '/vws/lore/0198c0de-0000-7000-8000-000000000001', `/md/${VERSION}/characters/Lin`]) {
      await expect(readWikiAgentKnowledge({ canonicalPath }, { origin: SITE, fetch })).rejects.toThrow();
    }
    expect(fetch).not.toHaveBeenCalled();
  });
});
