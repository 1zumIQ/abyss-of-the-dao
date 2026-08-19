import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  getNavigationRuntime,
  NAVIGATION_RUNTIME_KEY,
  registerNavigationRuntimeBootstrap,
  registerNavigationRuntimeFunctions,
} from '../../node_modules/vinext/dist/client/navigation-runtime.js';
import { generateBrowserEntry } from '../../node_modules/vinext/dist/entries/app-browser-entry.js';
import type { RouteManifest } from '../../node_modules/vinext/dist/routing/app-route-graph.js';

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
        paramNames: ['server-only-param-name'],
        rootParamNames: ['server-only-root-param-name'],
        rootBoundaryId: 'browser-root-boundary-id',
        pageId: 'browser-page-id',
        routeHandlerId: 'server-only-route-handler-id',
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
      layouts: new Map([['server-only-layout-map', {
        id: 'server-only-layout-map',
        treePath: '/',
        patternParts: [],
        paramNames: [],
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

describe('Vinext browser route manifest', () => {
  afterEach(() => {
    Reflect.deleteProperty(window, NAVIGATION_RUNTIME_KEY);
  });

  it('keeps browser navigation data and excludes server-only graph data', () => {
    const entry = generateBrowserEntry([], createRouteManifest());

    for (const browserValue of [
      'browser-graph-version',
      browserRouteId,
      'browser-pattern-part',
      'browser-page-id',
      'browser-layout-id',
      'browser-slot-id',
      'browser-slot-binding-id',
      'browser-interception-id',
      'browser-root-boundary-id',
    ]) {
      expect(entry).toContain(browserValue);
    }

    for (const serverOnlyValue of [
      'server-only-route-pattern',
      'server-only-param-name',
      'server-only-root-param-name',
      'server-only-route-handler-id',
      'server-only-template-id',
      'server-only-page-map',
      'server-only-handler-map',
      'server-only-layout-map',
      'server-only-template-map',
      'server-only-slot-map',
      'server-only-default-map',
      'server-only-boundary-map',
    ]) {
      expect(entry).not.toContain(serverOnlyValue);
    }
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
          isDynamic: route.isDynamic,
          rootBoundaryId: route.rootBoundaryId,
          pageId: route.pageId,
          layoutIds: route.layoutIds,
          slotIds: route.slotIds,
        }]]),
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
