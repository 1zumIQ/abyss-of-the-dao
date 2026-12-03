import { createElement, Suspense } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  getNavigationRuntime,
  NAVIGATION_RUNTIME_KEY,
  registerNavigationRuntimeBootstrap,
  registerNavigationRuntimeFunctions,
} from '../../../node_modules/vinext/dist/client/navigation-runtime.js';
import { generateBrowserRouteManifestModule } from '../../../node_modules/vinext/dist/entries/app-browser-entry.js';
import { decodeBrowserRouteManifest } from '../../../node_modules/vinext/dist/routing/browser-route-manifest.js';
import type { RouteManifest } from '../../../node_modules/vinext/dist/routing/app-route-graph.js';
import { deriveBfcacheSegmentIdentity } from '../../../node_modules/vinext/dist/server/bfcache-identity.js';
import { resolveAppPagePatternStateKey } from '../../../node_modules/vinext/dist/server/app-page-segment-state.js';
import {
  canCommitOptimisticRouteTemplate,
  createOptimisticRouteTemplate,
  getOptimisticRouteTemplateKey,
  resolveOptimisticNavigationPayload,
  resolveOptimisticNavigationParamsForHref,
} from '../../../node_modules/vinext/dist/server/app-optimistic-routing.js';

const browserRouteId = 'browser-route-id';

function createRouteManifest(): RouteManifest {
  return {
    graphVersion: 'browser-graph-version',
    segmentGraph: {
      routes: new Map([[browserRouteId, {
        id: browserRouteId,
        pattern: 'server-only-route-pattern',
        patternParts: ['browser-pattern-part'],
        isDynamic: true,
        paramNames: ['browser-param-name'],
        rootParamNames: ['server-only-root-param-name'],
        rootBoundaryId: 'browser-root-boundary-id',
        pageId: 'browser-page-id',
        routeHandlerId: null,
        layoutIds: ['browser-layout-id'],
        templateIds: ['server-only-template-id'],
        slotIds: ['browser-slot-id'],
      }]]),
      pages: new Map([['server-only-page-map', {
        id: 'server-only-page-map',
        routeId: browserRouteId,
        pattern: '/',
      }]]),
      routeHandlers: new Map([['server-only-handler-map', {
        id: 'server-only-handler-map',
        routeId: browserRouteId,
        pattern: '/',
      }]]),
      layouts: new Map([['browser-layout-id', {
        id: 'browser-layout-id',
        treePath: 'server-only-layout-tree-path',
        patternParts: ['browser-layout-pattern-part'],
        paramNames: ['server-only-layout-param-name'],
        rootBoundaryId: null,
      }]]),
      templates: new Map([['server-only-template-map', {
        id: 'server-only-template-map',
        treePath: '/',
        rootBoundaryId: null,
        ownerLayoutId: null,
        reset: { kind: 'remountSubtree', treePath: '/' },
      }]]),
      slots: new Map([['server-only-slot-map', {
        id: 'server-only-slot-map',
        key: 'modal',
        name: 'modal',
        ownerTreePath: '/',
        ownerLayoutId: null,
        rootBoundaryId: null,
        defaultId: null,
        hasDefault: false,
        hasPage: true,
      }]]),
      defaults: new Map([['server-only-default-map', {
        id: 'server-only-default-map',
        slotId: 'browser-slot-id',
        ownerTreePath: '/',
        ownerLayoutId: null,
        rootBoundaryId: null,
      }]]),
      slotBindings: new Map([['browser-slot-binding-id', {
        id: 'browser-slot-binding-id',
        routeId: browserRouteId,
        slotId: 'browser-slot-id',
        ownerLayoutId: 'browser-layout-id',
        state: 'active',
        defaultId: null,
        routeSegments: [],
      }]]),
      interceptions: new Map([['browser-interception-id', {
        id: 'browser-interception-id',
        sourcePattern: '/',
        sourcePatternParts: [],
        targetPattern: '/target',
        targetPatternParts: ['target'],
        slotId: 'browser-slot-id',
        ownerLayoutId: 'browser-layout-id',
        interceptingRouteId: browserRouteId,
        targetRouteId: browserRouteId,
      }]]),
      interceptionsBySlotId: new Map([['browser-slot-id', []]]),
      boundaries: new Map([['server-only-boundary-map', {
        id: 'server-only-boundary-map',
        outcome: 'error',
        treePath: '/',
        ownerLayoutId: null,
        rootBoundaryId: null,
      }]]),
      rootBoundaries: new Map([['browser-root-boundary-id', {
        id: 'browser-root-boundary-id',
        layoutId: 'browser-layout-id',
        treePath: '/',
      }]]),
    },
  };
}

// Execute the generated browser manifest module and decode it as the browser runtime does.
function loadProjectedManifest(manifest: RouteManifest): RouteManifest {
  const source = generateBrowserRouteManifestModule(manifest).replace(/^export default /u, 'return ');
  const wire = new Function(source)() as Parameters<typeof decodeBrowserRouteManifest>[0];
  return decodeBrowserRouteManifest(wire) as unknown as RouteManifest;
}

describe('Vinext browser route manifest', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, NAVIGATION_RUNTIME_KEY);
  });

  it('keeps browser navigation data and excludes server-only graph data', () => {
    const entry = generateBrowserRouteManifestModule(createRouteManifest());

    for (const browserValue of [
      'browser-graph-version',
      browserRouteId,
      'browser-pattern-part',
      'browser-param-name',
      'browser-page-id',
      'browser-layout-id',
      'browser-layout-pattern-part',
      'browser-slot-id',
      'browser-slot-binding-id',
      'browser-interception-id',
      'browser-root-boundary-id',
    ]) {
      expect(entry).toContain(browserValue);
    }

    for (const serverOnlyValue of [
      'server-only-route-pattern',
      'server-only-root-param-name',
      'server-only-template-id',
      'server-only-page-map',
      'server-only-handler-map',
      'server-only-layout-tree-path',
      'server-only-layout-param-name',
      'server-only-template-map',
      'server-only-slot-map',
      'server-only-default-map',
      'server-only-boundary-map',
    ]) {
      expect(entry).not.toContain(serverOnlyValue);
    }
  });

  it('keeps a mounted draft layout active when a projected loading template omits it', () => {
    const manifest = createRouteManifest();
    const layoutId = 'layout:/workshop/drafts/:draftId';
    const route = manifest.segmentGraph.routes.get(browserRouteId)!;
    manifest.segmentGraph.routes = new Map([[browserRouteId, {
      ...route,
      pattern: '/workshop/drafts/:draftId/info',
      patternParts: ['workshop', 'drafts', ':draftId', 'info'],
      paramNames: ['draftId'],
      layoutIds: [layoutId],
      slotIds: [],
      rootBoundaryId: null,
    }]]);
    manifest.segmentGraph.layouts = new Map([[layoutId, {
      id: layoutId,
      treePath: '/workshop/drafts/[draftId]',
      patternParts: ['workshop', 'drafts', ':draftId'],
      paramNames: ['draftId'],
      rootBoundaryId: null,
    }]]);
    manifest.segmentGraph.slotBindings = new Map();
    const canCommit = (routeManifest: RouteManifest) => canCommitOptimisticRouteTemplate({
      routeManifest,
      currentElements: {
        [layoutId]: 'mounted',
        __route: browserRouteId,
        __rootLayout: null,
        __layoutIds: [layoutId],
      },
      currentLayoutIds: [layoutId],
      currentParams: { draftId: 'current-draft' },
      targetRouteParams: { draftId: 'current-draft' },
      targetUrlParts: ['workshop', 'drafts', 'current-draft', 'info'],
      template: {
        routeId: browserRouteId,
        requiresResolvedHref: false,
        omittedLayoutIds: [layoutId],
        omittedBfcacheSegmentIds: [],
        elements: {},
        pageElementIds: [],
        mountedSlotsHeader: null,
        params: { draftId: 'current-draft' },
      },
    });

    expect(canCommit(manifest)).toBe(false);
    expect(canCommit(loadProjectedManifest(manifest))).toBe(false);
  });

  it('keeps direct dynamic templates reusable across route parameters', () => {
    const manifest = createRouteManifest();
    manifest.segmentGraph.routes.get(browserRouteId)!.patternParts = [':slug'];
    manifest.segmentGraph.routes.get(browserRouteId)!.paramNames = ['slug'];
    const template = createOptimisticRouteTemplate({
      basePath: '', href: '/first', routeManifest: loadProjectedManifest(manifest),
      interceptionContext: null, mountedSlotsHeader: null,
      elements: {
        __route: 'route:/first', __routeGraphId: browserRouteId, __rootLayout: null,
        'route:/first': createElement(Suspense, { fallback: 'Loading' }, 'Page'),
        'page:/first': 'Page',
      },
    });
    expect(template).toMatchObject({ routeId: browserRouteId, requiresResolvedHref: false });
    const payload = resolveOptimisticNavigationPayload({
      basePath: '', href: '/second', routeManifest: loadProjectedManifest(manifest),
      interceptionContext: null, mountedSlotsHeader: null,
      templates: new Map([[getOptimisticRouteTemplateKey({
        routeId: browserRouteId, interceptionContext: null, mountedSlotsHeader: null,
      }), template!]]),
    });
    expect(payload?.params).toEqual({ slug: 'second' });
  });

  it('rebinds a rewritten loading template to the target version', () => {
    const manifest = createRouteManifest();
    const route = manifest.segmentGraph.routes.get(browserRouteId)!;
    route.patternParts = [':locale', ':version', 'fortunes'];
    route.paramNames = ['locale', 'version'];
    route.slotIds = [];
    const layoutId = 'layout:/[locale]/[version]';
    route.layoutIds = [layoutId];
    manifest.segmentGraph.layouts = new Map([[layoutId, {
      id: layoutId, treePath: '/[locale]/[version]',
      patternParts: [':locale', ':version'], paramNames: ['locale', 'version'],
      rootBoundaryId: null,
    }]]);
    const identity = (version: string) => deriveBfcacheSegmentIdentity({
      kind: 'layout', graphId: layoutId, rootBoundaryId: null,
      boundSegmentKey: resolveAppPagePatternStateKey(
        [':locale', ':version'], { locale: 'en', version },
      ),
    });
    const routeManifest = loadProjectedManifest(manifest);
    const template = createOptimisticRouteTemplate({
      allowLoadingShell: true,
      basePath: '', href: '/v53/fortunes', routeManifest,
      interceptionContext: null, mountedSlotsHeader: null,
      elements: {
        __route: 'route:/en/v53/fortunes', __routeGraphId: browserRouteId, __rootLayout: null,
        __prefetchLoadingShell: 'LoadingBoundary',
        __bfcacheSegmentIdentities: { [layoutId]: identity('v53') },
        'route:/en/v53/fortunes': 'Loading',
        'page:/en/v53/fortunes': 'Page',
      },
    });
    expect(template?.params).toEqual({ locale: 'en', version: 'v53' });

    const payload = resolveOptimisticNavigationPayload({
      basePath: '', href: '/en/v54/fortunes', routeManifest,
      interceptionContext: null, mountedSlotsHeader: null,
      templates: new Map([[getOptimisticRouteTemplateKey({
        routeId: browserRouteId, interceptionContext: null, mountedSlotsHeader: null,
      }), template!]]),
    });
    expect(payload?.elements.__bfcacheSegmentIdentities).toEqual({ [layoutId]: identity('v54') });
  });

  it('preserves encoded route params when an active slot uses the same parameter names', () => {
    const manifest = createRouteManifest();
    const route = manifest.segmentGraph.routes.get(browserRouteId)!;
    const patternParts = [':version', 'lore', ':category', ':entry'];
    const paramNames = ['version', 'category', 'entry'];
    manifest.segmentGraph.routes = new Map([[browserRouteId, {
      ...route,
      pattern: '/:version/lore/:category/:entry',
      patternParts,
      paramNames,
    }]]);
    const binding = manifest.segmentGraph.slotBindings.get('browser-slot-binding-id')!;
    manifest.segmentGraph.slotBindings = new Map([[binding.id, {
      ...binding,
      slotPatternParts: patternParts,
      slotParamNames: paramNames,
    }]]);
    const expected = {
      version: 'v53',
      category: '%E5%A2%83%E7%95%8C',
      entry: '103-%E7%82%BC%E8%99%9A%E6%9C%9F',
    };
    const resolveParams = (routeManifest: RouteManifest) => resolveOptimisticNavigationParamsForHref({
      basePath: '',
      href: `http://localhost/v53/lore/${expected.category}/${expected.entry}`,
      routeManifest,
    });

    expect(resolveParams(manifest)).toEqual(expected);
    expect(resolveParams(loadProjectedManifest(manifest))).toEqual(expected);
  });

  it('remains registered when navigation functions attach', () => {
    const manifest = createRouteManifest();
    const route = manifest.segmentGraph.routes.get(browserRouteId)!;
    const browserManifest = {
      graphVersion: manifest.graphVersion,
      segmentGraph: {
        routes: new Map([[browserRouteId, {
          id: route.id,
          patternParts: route.patternParts,
          paramNames: route.paramNames,
          isDynamic: route.isDynamic,
          rootBoundaryId: route.rootBoundaryId,
          pageId: route.pageId,
          layoutIds: route.layoutIds,
          slotIds: route.slotIds,
        }]]),
        layouts: new Map([...manifest.segmentGraph.layouts].map(([id, layout]) => [id, {
          id: layout.id,
          patternParts: layout.patternParts,
          rootBoundaryId: layout.rootBoundaryId,
        }])),
        slotBindings: manifest.segmentGraph.slotBindings,
        interceptions: manifest.segmentGraph.interceptions,
        interceptionsBySlotId: manifest.segmentGraph.interceptionsBySlotId,
        rootBoundaries: manifest.segmentGraph.rootBoundaries,
      },
    };
    const rsc = { rsc: ['initial-rsc-chunk'] };

    registerNavigationRuntimeBootstrap({
      routeManifest: browserManifest,
      rsc,
    });
    expect(getNavigationRuntime()?.bootstrap).toMatchObject({
      routeManifest: browserManifest,
      rsc,
    });

    const navigate = vi.fn(async () => {});
    registerNavigationRuntimeFunctions({ navigate });

    expect(getNavigationRuntime()).toMatchObject({
      bootstrap: {
        routeManifest: browserManifest,
        rsc,
      },
      functions: { navigate },
    });
  });
});
