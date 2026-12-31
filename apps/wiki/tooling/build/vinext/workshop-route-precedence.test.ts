// @vitest-environment node

import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import { WIKI_ENTRY_KINDS } from '@daoyuan/content/wiki-dataset/identity';
import {
  workshopEntryEditionPath,
  workshopEntryEmbedPath,
  workshopEntryPath,
  workshopListPath,
} from '@daoyuan/content/wiki-dataset/routes';
import { markdownPath } from '@daoyuan/publishing/paths';
import {
  appRouteHasMainTreeLoadingBoundary,
  appRouter,
  matchAppRoute,
  type AppRoute,
} from '../../../node_modules/vinext/dist/routing/app-router.js';

/**
 * Workshop routes sit beside builtin `/{version}` routes under the locale:
 * the static `vws` segment next to the dynamic `[version]`.
 * This scans the real app directory with vinext's own route graph and
 * matcher, so a collision or a changed precedence fails here.
 */

const appDir = fileURLToPath(new URL('../../../src/app', import.meta.url));
const entry = '0198c0de-0000-7000-8000-000000000001';
const token = 'a'.repeat(64);
let routes: AppRoute[];

beforeAll(async () => {
  routes = await appRouter(appDir);
}, 60_000);

function resolve(url: string) {
  const match = matchAppRoute(url, routes);
  if (match === null) return null;
  const file = match.route.pagePath ?? match.route.routePath ?? null;
  return { route: match.route, file: file?.slice(appDir.length) ?? null, params: match.params };
}

describe('Workshop Dataset route precedence', () => {
  it.each([
    ['/en/v55', '/[locale]/(route-modal)/[version]/(gallery)/page.tsx', { version: 'v55' }],
    ['/en/v55/lore', '/[locale]/[version]/lore/page.tsx', { version: 'v55' }],
    ['/en/v55/characters/Lin', '/[locale]/[version]/characters/[name]/page.tsx', { version: 'v55', name: 'Lin' }],
    ['/en/embed/v55/characters/Lin', '/(embed)/[locale]/embed/(entry)/[version]/characters/[name]/page.tsx', { version: 'v55' }],
    ['/md', '/md/route.ts', {}],
    ['/md/v55', '/md/[version]/route.ts', { version: 'v55' }],
    ['/md/v55/characters', '/md/[version]/characters/route.ts', { version: 'v55' }],
    ['/md/v55/characters/Lin', '/md/[version]/characters/[name]/route.ts', { version: 'v55' }],
    ['/md/v55/fortunes/true', '/md/[version]/fortunes/[category]/route.ts', { version: 'v55', category: 'true' }],
    // Junk that the static segments do not complete still reaches the version
    // routes, whose compiled static params reject it without storing a 404;
    // a path below `/packages` reaches the catch-all: the Wiki has no package route.
    ['/en/lore', '/[locale]/(route-modal)/[version]/(gallery)/page.tsx', { version: 'lore' }],
    ['/en/characters', '/[locale]/(route-modal)/[version]/(gallery)/page.tsx', { version: 'characters' }],
    ['/en/packages', '/[locale]/(route-modal)/[version]/(gallery)/page.tsx', { version: 'packages' }],
    ['/en/packages/dlc%3Adaoyuan.template_character', '/[locale]/[...catchAll]/page.tsx', {}],
    ['/en/characters/Lin', '/[locale]/[...catchAll]/page.tsx', {}],
    [`/api/v1/catalog/v55/search/manifest.${token}.json`, '/api/v1/catalog/[version]/search/[resource]/route.ts', {
      version: 'v55',
      resource: `manifest.${token}.json`,
    }],
  ])('keeps the builtin route of %s', (url, file, params) => {
    const resolved = resolve(url);
    expect(resolved?.file).toBe(file);
    expect(resolved?.params).toMatchObject(params);
  });

  it('routes /en/vws/characters to the Workshop gallery page', () => {
    expect(resolve('/en/vws/characters')?.file).toBe('/[locale]/(route-modal)/vws/characters/page.tsx');
  });

  it.each([
    ['/en/vws', '/[locale]/vws/page.tsx'],
    ['/en/vws/lore', '/[locale]/vws/lore/page.tsx'],
    ['/md/vws', '/md/vws/route.ts'],
    ['/md/vws/characters', '/md/vws/characters/route.ts'],
    ['/md/vws/lore', '/md/vws/lore/route.ts'],
    [`/en/vws/characters/${entry}`, '/[locale]/vws/characters/[entryId]/page.tsx'],
    [`/en/vws/lore/${entry}`, '/[locale]/vws/lore/[entryId]/page.tsx'],
    [`/en/embed/vws/characters/${entry}`, '/(embed)/[locale]/embed/(entry)/vws/characters/[entryId]/page.tsx'],
    [`/en/embed/vws/lore/${entry}`, '/(embed)/[locale]/embed/(entry)/vws/lore/[entryId]/page.tsx'],
    [`/md/vws/characters/${entry}`, '/md/vws/characters/[entryId]/route.ts'],
    [`/md/vws/lore/${entry}`, '/md/vws/lore/[entryId]/route.ts'],
    [`/api/v1/workshop-search/lore.orama.${token}.json`, '/api/v1/workshop-search/[resource]/route.ts'],
  ])('routes %s to its Workshop route, above no loading boundary', (url, file) => {
    const resolved = resolve(url);
    expect(resolved?.file).toBe(file);
    // The page's own reads gate the response status: no Suspense boundary above it.
    expect(appRouteHasMainTreeLoadingBoundary(resolved!.route)).toBe(false);
  });

  // The route directories are literals Next reads; each kind's paths come from Content.
  it.each(WIKI_ENTRY_KINDS)('serves every Workshop path Content builds for %s entries', (kind) => {
    const entryId = `workshop:${entry}`;
    const list = workshopListPath(kind);
    expect(resolve(`/en${list}`)?.file).toMatch(new RegExp(`^/\\[locale\\](?:/\\(route-modal\\))?${list}/page\\.tsx$`, 'u'));
    expect(resolve(`/en${workshopEntryPath(kind, entryId)}`)?.file).toBe(`/[locale]${list}/[entryId]/page.tsx`);
    expect(resolve(`/en${workshopEntryEmbedPath(kind, entryId)}`)?.file).toBe(`/(embed)/[locale]/embed/(entry)${list}/[entryId]/page.tsx`);
    expect(resolve(markdownPath(workshopEntryPath(kind, entryId)))?.file).toBe(`/md${list}/[entryId]/route.ts`);
    const edition = resolve(workshopEntryEditionPath(kind, entryId, '1.0.0'));
    expect(edition?.file).toBe('/api/v1/workshop-entries/[kind]/[entryId]/releases/[version]/route.ts');
    expect(edition?.params).toMatchObject({ kind, entryId: entry, version: '1.0.0' });
  });

  it('opens Workshop details in the Modal slot through the transport and by interception', () => {
    for (const kind of WIKI_ENTRY_KINDS) {
      const transport = resolve(`/en/modal${workshopListPath(kind)}/${entry}`);
      expect(transport?.route.parallelSlots.map(({ pagePath }) => pagePath?.slice(appDir.length)))
        .toContain(`/[locale]/(route-modal)/@modal/modal${workshopListPath(kind)}/[entryId]/page.tsx`);
    }

    const gallery = resolve('/en/vws/characters');
    const intercepted = gallery?.route.parallelSlots
      .flatMap(({ interceptingRoutes }) => interceptingRoutes.map(({ targetPattern }) => targetPattern));
    expect(intercepted).toEqual(expect.arrayContaining([
      '/:locale/vws/lore/:entryId',
      '/:locale/:version/characters/:name',
    ]));
    // Interception gives a static segment no precedence, so one page intercepts characters of every source.
    expect(intercepted).not.toContain('/:locale/vws/characters/:entryId');
  });

  it('generates no Wiki route under the Workshop Worker prefix', () => {
    const patterns = routes.map(({ pattern }) => pattern.replace(/^\/:locale/u, ''));
    expect(patterns.filter((pattern) => /^\/workshop(?:\/|$)/u.test(pattern))).toEqual([]);
  });
});
