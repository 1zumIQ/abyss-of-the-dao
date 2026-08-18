import { describe, expect, it } from 'vitest';

import {
  resolveManifestNavigationInterceptionContext,
  resolveMiddlewareRewriteNavigationInterceptionContext,
} from '../../node_modules/vinext/dist/server/app-browser-interception-context.js';

type ResolverOptions = Parameters<typeof resolveManifestNavigationInterceptionContext>[0];

const manifestRouteId = 'route:/:version/lore/:entry';
const modalOwnerLayoutId = 'layout:/(route-modal)';

function createRouteManifest(
  layoutIds: readonly string[],
  ownerLayoutId: string | null = modalOwnerLayoutId,
): NonNullable<ResolverOptions['routeManifest']> {
  return {
    segmentGraph: {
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
});
