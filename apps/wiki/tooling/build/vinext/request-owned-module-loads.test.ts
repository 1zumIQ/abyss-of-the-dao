// @vitest-environment node

import { describe, expect, it, vi } from 'vitest';

import { runWithExecutionContext } from '../../../node_modules/vinext/dist/shims/request-context.js';
import {
  ensureAppRouteModulesLoaded,
  loadAppInterceptLayouts,
  loadAppInterceptNotFound,
  loadAppInterceptPage,
  loadAppInterceptOwnerDefault,
} from '../../../node_modules/vinext/dist/server/app-route-module-loader.js';

/**
 * workerd ties a dynamic `import()` to the request that starts it. When that
 * request ends first, its import can stay pending forever; these loaders
 * stand in for that with a first call that never settles.
 */
function strandedFirstImport(module: object) {
  return vi.fn<() => Promise<object>>()
    .mockReturnValueOnce(new Promise<never>(() => {}))
    .mockResolvedValue(module);
}

const pageModule = { default: () => null };
const layoutModule = { default: () => null };

describe('vinext route module loads', () => {
  it('loads a route for a request after an earlier request\'s import was stranded', async () => {
    const route = { pattern: '/[locale]/[version]/lore', page: null, __loadPage: strandedFirstImport(pageModule) };

    void ensureAppRouteModulesLoaded(route);

    await expect(ensureAppRouteModulesLoaded(route)).resolves.toMatchObject({ page: pageModule });
  });

  it('shares a loaded route with later requests without importing again', async () => {
    const loadPage = vi.fn(async () => pageModule);
    const route = { pattern: '/[locale]/embed/applause', page: null, __loadPage: loadPage };

    await ensureAppRouteModulesLoaded(route);

    expect(ensureAppRouteModulesLoaded(route)).toBe(route);
    expect(loadPage).toHaveBeenCalledTimes(1);
  });

  it('loads the whole intercepting route after a previous request stranded its slot import', async () => {
    const route = { slots: { modal: { layout: null, __loadLayout: strandedFirstImport(layoutModule) } } };
    const options = { rendersInterceptionSource: true, rendersWholeInterceptingRoute: true, interceptSlotKey: 'modal' };
    const waitUntil = vi.fn();
    void runWithExecutionContext({ waitUntil }, () => ensureAppRouteModulesLoaded(route, options));
    await expect(ensureAppRouteModulesLoaded(route, options)).resolves.toMatchObject({
      slots: { modal: { layout: layoutModule } },
    });
    expect(waitUntil).not.toHaveBeenCalled();
  });

  type Intercept = {
    page?: unknown;
    __pageLoader?: () => Promise<unknown>;
    ownerDefault?: unknown;
    __loadOwnerDefault?: () => Promise<unknown>;
    notFound?: unknown;
    __loadNotFound?: () => Promise<unknown>;
    interceptLayouts?: unknown[];
    __loadInterceptLayouts?: Array<() => Promise<unknown>>;
    __loadState: { page: unknown; notFound: unknown };
  };

  it.each([
    {
      part: 'page',
      load: (intercept: Intercept) => loadAppInterceptPage(intercept),
      intercept: (load: () => Promise<unknown>): Intercept => ({ page: null, __pageLoader: load, __loadState: { page: null, notFound: null } }),
      loaded: (intercept: Intercept) => intercept.page,
    },
    {
      part: 'not-found boundary',
      load: (intercept: Intercept) => loadAppInterceptNotFound(intercept),
      intercept: (load: () => Promise<unknown>): Intercept => ({ notFound: null, __loadNotFound: load, __loadState: { page: null, notFound: null } }),
      loaded: (intercept: Intercept) => intercept.notFound,
    },
    {
      part: 'owner default',
      load: (intercept: Intercept) => loadAppInterceptOwnerDefault(intercept),
      intercept: (load: () => Promise<unknown>): Intercept => ({ ownerDefault: null, __loadOwnerDefault: load, __loadState: { page: null, notFound: null } }),
      loaded: (intercept: Intercept) => intercept.ownerDefault,
    },
    {
      part: 'layout',
      load: (intercept: Intercept) => loadAppInterceptLayouts(intercept),
      intercept: (load: () => Promise<unknown>): Intercept => ({ interceptLayouts: [null], __loadInterceptLayouts: [load], __loadState: { page: null, notFound: null } }),
      loaded: (intercept: Intercept) => intercept.interceptLayouts?.[0],
    },
  ])('loads an intercept $part after an earlier request\'s import was stranded', async ({ load, intercept, loaded }) => {
    const shared = intercept(strandedFirstImport(layoutModule));

    void load(shared);
    await load(shared);

    expect(loaded(shared)).toBe(layoutModule);
  });
});
