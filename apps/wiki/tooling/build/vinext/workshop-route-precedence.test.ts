// @vitest-environment node

import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  appRouteHasMainTreeLoadingBoundary,
  appRouter,
  matchAppRoute,
  type AppRoute,
} from '../../../node_modules/vinext/dist/routing/app-router.js';

/**
 * Workshop Dataset routes sit beside builtin `/{version}` routes under the
 * locale: static `packages`, `characters` and `lore` segments next to the
 * dynamic `[version]`. This scans the real app directory with vinext's own
 * route graph and matcher, so a collision or a changed precedence fails here.
 */

const appDir = fileURLToPath(new URL('../../../src/app', import.meta.url));
const entry = '0198c0de-0000-7000-8000-000000000001';
const token = 'a'.repeat(64);
const packageSegment = 'dlc%3Adaoyuan.template_character';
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
    ['/en/embed/v55/characters/Lin', '/[locale]/embed/[version]/characters/[name]/page.tsx', { version: 'v55' }],
    ['/md/v55/characters/Lin', '/md/[version]/characters/[name]/route.ts', { version: 'v55' }],
    // Junk that the static segments do not complete still reaches the version
    // routes, whose compiled static params reject it without storing a 404.
    ['/en/lore', '/[locale]/(route-modal)/[version]/(gallery)/page.tsx', { version: 'lore' }],
    ['/en/characters', '/[locale]/(route-modal)/[version]/(gallery)/page.tsx', { version: 'characters' }],
    ['/en/packages', '/[locale]/(route-modal)/[version]/(gallery)/page.tsx', { version: 'packages' }],
    ['/en/lore/workshop', '/[locale]/[...catchAll]/page.tsx', {}],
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

  it.each([
    [`/en/packages/${packageSegment}`, '/[locale]/(route-modal)/packages/[packageId]/page.tsx'],
    [`/en/packages/${packageSegment}/lore`, '/[locale]/packages/[packageId]/lore/page.tsx'],
    [`/en/packages/${packageSegment}/lore/Places`, '/[locale]/packages/[packageId]/lore/[category]/page.tsx'],
    [`/en/characters/workshop/${entry}`, '/[locale]/characters/workshop/[entryId]/page.tsx'],
    [`/en/lore/workshop/${entry}`, '/[locale]/lore/workshop/[entryId]/page.tsx'],
    [`/en/embed/characters/workshop/${entry}`, '/[locale]/embed/characters/workshop/[entryId]/page.tsx'],
    [`/en/embed/lore/workshop/${entry}`, '/[locale]/embed/lore/workshop/[entryId]/page.tsx'],
    [`/md/characters/workshop/${entry}`, '/md/characters/workshop/[entryId]/route.ts'],
    [`/md/lore/workshop/${entry}`, '/md/lore/workshop/[entryId]/route.ts'],
    [`/md/negotiated/characters/workshop/${entry}`, '/md/negotiated/characters/workshop/[entryId]/route.ts'],
    [`/md/negotiated/lore/workshop/${entry}`, '/md/negotiated/lore/workshop/[entryId]/route.ts'],
    [`/api/v1/packages/search/lore.orama.${token}.json`, '/api/v1/packages/search/[resource]/route.ts'],
  ])('routes %s to its Workshop route, above no loading boundary', (url, file) => {
    const resolved = resolve(url);
    expect(resolved?.file).toBe(file);
    // The page's own reads gate the response status: no Suspense boundary above it.
    expect(appRouteHasMainTreeLoadingBoundary(resolved!.route)).toBe(false);
  });

  it('hands the page the decoded package ID', () => {
    expect(resolve(`/en/packages/${packageSegment}/lore/Places`)?.params).toEqual({
      locale: 'en',
      packageId: 'dlc:daoyuan.template_character',
      category: 'Places',
    });
  });

  it('opens Workshop details in the Modal slot through the transport and by interception', () => {
    for (const kind of ['characters', 'lore']) {
      const transport = resolve(`/en/modal/${kind}/workshop/${entry}`);
      expect(transport?.route.parallelSlots.map(({ pagePath }) => pagePath?.slice(appDir.length)))
        .toContain(`/[locale]/(route-modal)/@modal/modal/${kind}/workshop/[entryId]/page.tsx`);
    }

    const gallery = resolve(`/en/packages/${packageSegment}`);
    const intercepted = gallery?.route.parallelSlots
      .flatMap(({ interceptingRoutes }) => interceptingRoutes.map(({ targetPattern }) => targetPattern));
    expect(intercepted).toEqual(expect.arrayContaining([
      '/:locale/characters/workshop/:entryId',
      '/:locale/lore/workshop/:entryId',
      '/:locale/:version/characters/:name',
    ]));
  });

  it('generates no Wiki route under the Workshop Worker prefix', () => {
    const patterns = routes.map(({ pattern }) => pattern.replace(/^\/:locale/u, ''));
    expect(patterns.filter((pattern) => /^\/workshop(?:\/|$)/u.test(pattern))).toEqual([]);
  });
});
