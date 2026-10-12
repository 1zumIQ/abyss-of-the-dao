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
const rootLayout = 'apps/wiki/src/app/layout.tsx';
const discordStartRoute = 'apps/wiki/src/app/api/auth/discord/start/route.ts';
const applauseServerRoot = 'apps/wiki/src/modules/catalog/applause/server/';
const loreIndexRouteEntries = [
  'apps/wiki/src/app/[version]/lore/layout.tsx',
  'apps/wiki/src/app/[version]/lore/page.tsx',
] as const;

const markdownRuntimePackages = new Set([
  '@daoyuan/catalog/terms/popover/markdown',
  'react-markdown',
]);

const rootRouteOwnedRuntimeFiles = [
  'apps/wiki/src/modules/catalog/preferences/ui/DomainMigrationImport.tsx',
  'apps/wiki/src/modules/catalog/modal/character/CharacterModalShell.tsx',
  'apps/wiki/src/modules/catalog/modal/lore/LoreModalShell.tsx',
  'apps/wiki/src/modules/catalog/terms/ui/MarkdownSection.tsx',
] as const;

const loreIndexRouteOwnedRuntimeFiles = [
  'apps/wiki/src/app/composition/lore/LoreEntryPage.tsx',
  'apps/wiki/src/modules/catalog/terms/ui/MarkdownSection.tsx',
] as const;

describe('Wiki route runtime boundaries', () => {
  let graph: ImportGraph;

  beforeAll(() => {
    graph = buildImportGraph({
      projectRoot: repositoryRoot,
      tsconfigPath: 'apps/wiki/tsconfig.json',
      sourceRoots: ['apps/wiki/src'],
    });
  }, 30_000);

  it('keeps route-owned modal, migration, and Markdown views out of the root layout', () => {
    expectStaticClosureToExclude(
      graph,
      [rootLayout],
      rootRouteOwnedRuntimeFiles,
    );
  });

  it('keeps the Lore entry view and Markdown out of the Lore index route', () => {
    expectStaticClosureToExclude(
      graph,
      loreIndexRouteEntries,
      loreIndexRouteOwnedRuntimeFiles,
    );
  });

  it('keeps the Discord login start route outside the Applause runtime', () => {
    const closure = collectStaticRuntimeClosure(graph, [discordStartRoute]);
    const violations = [...closure.files]
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => file.startsWith(applauseServerRoot))
      .sort();

    expect(violations).toEqual([]);
  });
});

function expectStaticClosureToExclude(
  graph: ImportGraph,
  entryFiles: readonly string[],
  forbiddenFiles: readonly string[],
): void {
  const closure = collectStaticRuntimeClosure(graph, entryFiles);
  const runtimeImportViolations = closure.edges
    .filter(({ specifier }) => markdownRuntimePackages.has(specifier))
    .map((edge) => (
      `${projectRelativePath(graph, edge.from)}:${edge.line} -> ${edge.specifier}`
    ));
  const runtimeFileViolations = [...closure.files]
    .map((file) => projectRelativePath(graph, file))
    .filter((file) => forbiddenFiles.includes(file))
    .sort();

  expect(runtimeImportViolations).toEqual([]);
  expect(runtimeFileViolations).toEqual([]);
}

function collectStaticRuntimeClosure(
  graph: ImportGraph,
  entryFiles: readonly string[],
): Readonly<{
  edges: readonly ImportEdge[];
  files: ReadonlySet<string>;
}> {
  const files = new Set<string>();
  const edges: ImportEdge[] = [];
  const pending = entryFiles.map((entryFile) => (
    path.resolve(repositoryRoot, entryFile)
  ));

  while (pending.length > 0) {
    const file = pending.pop();
    if (file === undefined || files.has(file)) continue;
    const node = graph.nodes.get(file);
    if (node === undefined) {
      throw new Error(`Missing Wiki entry in import graph: ${file}`);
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
