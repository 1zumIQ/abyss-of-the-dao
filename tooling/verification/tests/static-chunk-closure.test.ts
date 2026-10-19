import { describe, expect, it } from 'vitest';

import {
  clientChunksForRoutes,
  findStaticClosureModule,
  type StaticChunk,
} from '../performance/static-chunk-closure';
import type { ImportGraphNode } from '../module-boundaries/graph';

describe('static chunk closure', () => {
  it('finds modules across entries and static dependencies without following lazy imports', () => {
    const chunks = new Map<string, StaticChunk>([
      ['shared.js', {
        fileName: 'shared.js',
        imports: [],
        modules: { '/node_modules/@sentry/core.js': {} },
      }],
      ['observability.js', {
        fileName: 'observability.js',
        imports: [],
        modules: { '/src/observability/bootstrap.ts': {} },
      }],
    ]);
    const entry = {
      fileName: 'entry.js',
      imports: ['shared.js'],
      dynamicImports: ['observability.js'],
      modules: { '/src/instrumentation-client.ts': {} },
    };
    const route = {
      fileName: 'route.js',
      imports: ['shared.js'],
      modules: { '/src/route.tsx': {} },
    };

    expect(findStaticClosureModule(
      [entry, route],
      fileName => chunks.get(fileName),
      moduleId => moduleId.includes('@sentry'),
    )).toBe('/node_modules/@sentry/core.js');
    expect(findStaticClosureModule(
      [entry, route],
      fileName => chunks.get(fileName),
      moduleId => moduleId.includes('observability'),
    )).toBeUndefined();
    expect(findStaticClosureModule(
      [entry, route],
      fileName => chunks.get(fileName),
      moduleId => moduleId === '/src/route.tsx',
    )).toBe('/src/route.tsx');
  });

  it('maps route client boundaries to emitted chunks without server, lazy or type-only dependencies', () => {
    const node = (file: string, client = false): ImportGraphNode => ({
      file,
      directives: new Set(client ? ['use client'] : []),
      imports: [],
      environmentVariables: new Set(),
      hasDynamicEnvironmentAccess: false,
    });
    const route = node('/page.tsx');
    route.imports = [
      { from: route.file, to: '/client.tsx', specifier: './client', line: 1, typeOnly: false, dynamic: false },
      { from: route.file, to: '/lazy.tsx', specifier: './lazy', line: 2, typeOnly: false, dynamic: true },
      { from: route.file, to: '/types.tsx', specifier: './types', line: 3, typeOnly: true, dynamic: false },
      { from: route.file, to: '/server.ts', specifier: './server', line: 4, typeOnly: false, dynamic: false },
    ];
    const graph = {
      projectRoot: '/',
      nodes: new Map([
        [route.file, route],
        ['/client.tsx', node('/client.tsx', true)],
        ['/lazy.tsx', node('/lazy.tsx', true)],
        ['/types.tsx', node('/types.tsx', true)],
        ['/server.ts', node('/server.ts')],
      ]),
    };
    const chunks = ['client.tsx', 'lazy.tsx', 'types.tsx', 'server.ts'].map(file => ({
      fileName: `${file}.js`, imports: [], modules: { [`/${file}`]: {} },
    }));
    expect(clientChunksForRoutes(graph, ['/page.tsx'], chunks)).toEqual([chunks[0]]);
    expect(() => clientChunksForRoutes(graph, ['/missing.tsx'], chunks)).toThrow('Missing route source');
    expect(() => clientChunksForRoutes(graph, ['/page.tsx'], [])).toThrow('No emitted client entries');
  });
});
