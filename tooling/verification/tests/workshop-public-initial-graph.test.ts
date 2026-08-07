import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildImportGraph,
  projectRelativePath,
  type ImportEdge,
  type ImportGraph,
} from '@daoyuan/verification/module-boundaries/graph';

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));

const publicEntryFiles = [
  'apps/workshop/src/app/workshop/layout.tsx',
  'apps/workshop/src/app/workshop/error.tsx',
  'apps/workshop/src/app/workshop/not-found.tsx',
  'apps/workshop/src/app/workshop/(consumer)/layout.tsx',
  'apps/workshop/src/app/workshop/(consumer)/page.tsx',
  'apps/workshop/src/app/workshop/(consumer)/not-found.tsx',
  'apps/workshop/src/app/workshop/(consumer)/packages/[packageId]/page.tsx',
  'apps/workshop/src/app/workshop/(consumer)/packages/[packageId]/releases/[version]/page.tsx',
  'apps/workshop/src/app/workshop/(consumer)/publishers/[publisherId]/page.tsx',
] as const;

const configurationEntryFiles = [
  'apps/workshop/src/app/workshop/layout.tsx',
  'apps/workshop/src/app/workshop/(consumer)/layout.tsx',
  'apps/workshop/src/app/workshop/(consumer)/configurations/page.tsx',
] as const;

const forbiddenRuntimeBarrels = new Set([
  '@/modules/local-preview/client',
  '@/modules/local-preview/ui/components',
  '@/modules/local-preview/ui/panel',
  '@/modules/local-preview/ui/session',
  '@/modules/local-preview/worker',
  '@/modules/registry/ui/client',
  '@/modules/shell/ui',
]);

const forbiddenRuntimePackages = new Set([
  '#resolver-wasm',
  '@dagrejs/dagre',
  '@xyflow/react',
]);

const forbiddenRuntimeFiles = [
  'apps/workshop/generated/resolver/',
  'apps/workshop/src/modules/local-preview/client/private-artifact-fetch.ts',
  'apps/workshop/src/modules/local-preview/client/tavern-apply-client.ts',
  'apps/workshop/src/modules/local-preview/client/tavern-bridge.ts',
  'apps/workshop/src/modules/local-preview/client/workshop-preview-session.ts',
  'apps/workshop/src/modules/local-preview/ui/components/',
  'apps/workshop/src/modules/local-preview/ui/panel/WorkshopTavernSnapshotPicker.tsx',
  'apps/workshop/src/modules/local-preview/ui/session/create-workshop-preview-session.ts',
  'apps/workshop/src/modules/local-preview/worker/',
] as const;

describe('Workshop public initial runtime graph', () => {
  let graph: ImportGraph;

  beforeAll(() => {
    graph = buildImportGraph({
      projectRoot: repositoryRoot,
      tsconfigPath: 'apps/workshop/tsconfig.json',
      sourceRoots: [
        'apps/workshop/src',
        'packages/catalog/src',
      ],
    });
  }, 15_000);

  it('keeps Preview, Tavern, private artifacts, WASM, and graph rendering lazy', () => {
    const closure = collectStaticRuntimeClosure(graph, publicEntryFiles);
    const runtimeImportViolations = closure.edges
      .filter(({ specifier }) => (
        forbiddenRuntimeBarrels.has(specifier)
        || forbiddenRuntimePackages.has(specifier)
      ))
      .map((edge) => (
        `${projectRelativePath(graph, edge.from)}:${edge.line} -> ${edge.specifier}`
      ));
    const runtimeFileViolations = collectRuntimeFileTargets(closure)
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => forbiddenRuntimeFiles.some((forbidden) => (
        file === forbidden || file.startsWith(forbidden)
      )))
      .sort();

    expect(runtimeImportViolations).toEqual([]);
    expect(runtimeFileViolations).toEqual([]);
  });

  it('keeps the main-thread Preview transport isolated from Worker runtime and WASM', () => {
    const closure = collectStaticRuntimeClosure(graph, [
      'apps/workshop/src/modules/local-preview/ui/session/create-workshop-preview-session.ts',
    ]);
    const forbiddenImports = new Set([
      '@/modules/local-preview/client',
      '@/modules/local-preview/worker',
      '#resolver-wasm',
    ]);
    const forbiddenFiles = [
      'apps/workshop/generated/resolver/',
      'apps/workshop/src/modules/local-preview/client/index.ts',
      'apps/workshop/src/modules/local-preview/worker/index.ts',
      'apps/workshop/src/modules/local-preview/worker/runtime.ts',
      'apps/workshop/src/modules/local-preview/worker/wasm-resolver-kernel.ts',
    ] as const;

    expect(closure.edges
      .filter(({ specifier }) => forbiddenImports.has(specifier))
      .map(({ specifier }) => specifier)).toEqual([]);
    expect(collectRuntimeFileTargets(closure)
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => forbiddenFiles.some((forbidden) => (
        file === forbidden || file.startsWith(forbidden)
      )))
      .sort()).toEqual([]);
  });

  it('keeps configuration initial code out of artifact verification runtimes', () => {
    const closure = collectStaticRuntimeClosure(graph, configurationEntryFiles);
    const forbiddenImports = new Set([
      '@daoyuan/catalog/embed/protocol',
      '@daoyuan/catalog/embed/protocol/workshop-dymod/transport-verifier',
      '@zip.js/zip.js',
      'postcss',
      'postcss-value-parser',
    ]);
    const forbiddenFiles = [
      'apps/workshop/src/modules/content/server/resource-references/css.ts',
      'apps/workshop/src/modules/dymod/server/archive-reader.ts',
      'packages/catalog/src/embed/protocol/index.ts',
      'packages/catalog/src/embed/protocol/workshop-dymod/index.ts',
      'packages/catalog/src/embed/protocol/workshop-dymod/transport-verifier.ts',
      'packages/catalog/src/embed/protocol/workshop-dymod/zip-profile.ts',
    ] as const;

    expect(closure.edges
      .filter(({ specifier }) => forbiddenImports.has(specifier))
      .map((edge) => (
        `${projectRelativePath(graph, edge.from)}:${edge.line} -> ${edge.specifier}`
      ))).toEqual([]);
    expect(collectRuntimeFileTargets(closure)
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => forbiddenFiles.includes(
        file as (typeof forbiddenFiles)[number],
      ))
      .sort()).toEqual([]);
  });

  it('keeps the Registry readiness leaf out of compiler, image, and Workflow runtimes', () => {
    const closure = collectStaticRuntimeClosure(graph, [
      'apps/workshop/src/app/workshop/api/readyz/registry/route.ts',
    ]);
    const forbiddenPackageImports = closure.edges
      .filter(({ specifier }) => {
        const normalized = specifier.toLowerCase();
        return normalized.includes('sharp')
          || normalized.includes('libvips')
          || specifier === 'workflow'
          || specifier.startsWith('workflow/');
      })
      .map((edge) => (
        `${projectRelativePath(graph, edge.from)}:${edge.line} -> ${edge.specifier}`
      ));
    const forbiddenFiles = [
      'apps/workshop/src/modules/assets/server/',
      'apps/workshop/src/modules/dymod/server/archive-builder.ts',
      'apps/workshop/src/modules/dymod/server/content-compiler.ts',
      'apps/workshop/src/modules/monitoring/server/readiness.ts',
      'apps/workshop/src/modules/publication/workflow/',
      'apps/workshop/src/modules/registry/server/index.ts',
    ] as const;
    const forbiddenRuntimeFiles = collectRuntimeFileTargets(closure)
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => forbiddenFiles.some((forbidden) => (
        file === forbidden || file.startsWith(forbidden)
      )))
      .sort();

    expect(forbiddenPackageImports).toEqual([]);
    expect(forbiddenRuntimeFiles).toEqual([]);
  });
});

function collectStaticRuntimeClosure(
  graph: ImportGraph,
  entryFiles: readonly string[],
): Readonly<{
  edges: readonly ImportEdge[];
  files: ReadonlySet<string>;
}> {
  const files = new Set<string>();
  const edges: ImportEdge[] = [];
  const pending = entryFiles.map((file) => path.resolve(repositoryRoot, file));

  while (pending.length > 0) {
    const file = pending.pop();
    if (file === undefined || files.has(file)) continue;
    const node = graph.nodes.get(file);
    if (node === undefined) {
      throw new Error(`Missing public entry in import graph: ${file}`);
    }
    files.add(file);

    for (const edge of node.imports) {
      if (edge.typeOnly || edge.dynamic) continue;
      edges.push(edge);
      if (
        edge.to !== null
        && graph.nodes.has(edge.to)
        && !files.has(edge.to)
      ) {
        pending.push(edge.to);
      }
    }
  }

  return Object.freeze({
    edges: Object.freeze(edges),
    files,
  });
}

function collectRuntimeFileTargets(
  closure: Readonly<{
    edges: readonly ImportEdge[];
    files: ReadonlySet<string>;
  }>,
): readonly string[] {
  return [...new Set([
    ...closure.files,
    ...closure.edges.flatMap(({ to }) => to === null ? [] : [to]),
  ])];
}
