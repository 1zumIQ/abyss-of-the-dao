import { afterEach, describe, expect, it } from 'vitest';

import {
  NAVIGATION_RUNTIME_KEY,
  registerNavigationRuntimeBootstrap,
} from '../../../node_modules/vinext/dist/client/navigation-runtime.js';
import { getPrefetchInterceptionContext } from '../../../node_modules/vinext/dist/shims/app-router-navigation.js';

import {
  resolveManifestNavigationInterceptionContext,
  resolveMiddlewareRewriteNavigationInterceptionContext,
} from '../../../node_modules/vinext/dist/server/app-browser-interception-context.js';

type ResolverOptions = Parameters<typeof resolveManifestNavigationInterceptionContext>[0];

const manifestRouteId = 'route:/:version/lore/:entry';
const modalOwnerLayoutId = 'layout:/(route-modal)';

function createRouteManifest(
  layoutIds: readonly string[],
  ownerLayoutId: string | null = modalOwnerLayoutId,
): NonNullable<ResolverOptions['routeManifest']> {
  return {
    graphVersion: 'test',
    segmentGraph: {
      boundaries: new Map(),
      defaults: new Map(),
      routes: new Map([
        [manifestRouteId, { id: manifestRouteId, layoutIds }],
      ]),
      interceptions: new Map([
        ['interception:modal-target', {
          id: 'interception:modal-target',
          sourcePattern: '/',
          sourcePatternParts: [],
          targetPattern: '/target',
          targetPatternParts: ['target'],
          slotId: 'slot:modal:/(route-modal)',
          ownerLayoutId,
          interceptingRouteId: 'route:/target',
          targetRouteId: 'route:/target',
        }],
      ]),
      interceptionsBySlotId: new Map(),
      layouts: new Map(),
      pages: new Map(),
      rootBoundaries: new Map(),
      routeHandlers: new Map(),
      slotBindings: new Map(),
      slots: new Map(),
      templates: new Map(),
    },
  } as unknown as NonNullable<ResolverOptions['routeManifest']>;
}

function resolve(layoutIds: readonly string[]) {
  return resolveManifestNavigationInterceptionContext({
    basePath: '',
    currentLayoutIds: layoutIds,
    currentPathname: '/lore/current',
    routeManifest: createRouteManifest(layoutIds),
    targetPathname: '/target',
  });
}

describe('vinext interception route ownership', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, NAVIGATION_RUNTIME_KEY);
  });

  it('does not apply an intercepted route outside its owner layout', () => {
    expect(resolve(['layout:/', 'layout:/lore'])).toBeNull();
  });

  it('keeps interception active inside its owner layout', () => {
    expect(resolve(['layout:/', modalOwnerLayoutId])).toBe('/lore/current');
  });

  it('applies the same owner boundary to middleware rewrite matching', () => {
    expect(resolveMiddlewareRewriteNavigationInterceptionContext({
      basePath: '',
      currentLayoutIds: ['layout:/', 'layout:/lore'],
      currentMatchedPathname: '/lore/current',
      currentPathname: '/public-lore/current',
      routeManifest: createRouteManifest(['layout:/', 'layout:/lore']),
      targetPathname: '/target',
    })).toBeNull();
  });

  it('preserves ownerless interception matching', () => {
    expect(resolveManifestNavigationInterceptionContext({
      basePath: '',
      currentLayoutIds: ['layout:/'],
      currentPathname: '/lore/current',
      routeManifest: createRouteManifest(['layout:/'], null),
      targetPathname: '/target',
    })).toBe('/lore/current');
  });

  it('fails prefetch interception closed until runtime ownership is available', () => {
    registerNavigationRuntimeBootstrap({
      routeManifest: createRouteManifest(['layout:/', 'layout:/lore']),
    });

    expect(getPrefetchInterceptionContext('/target')).toBeNull();
  });
});
