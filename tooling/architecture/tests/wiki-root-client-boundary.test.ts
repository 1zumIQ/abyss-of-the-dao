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

const forbiddenRuntimePackages = new Set([
  '@daoyuan/catalog/terms/popover/markdown',
  'react-markdown',
]);

const routeOwnedRuntimeFiles = [
  'apps/wiki/src/modules/catalog/modal/character/CharacterModalShell.tsx',
  'apps/wiki/src/modules/catalog/modal/lore/LoreModalShell.tsx',
  'apps/wiki/src/modules/catalog/terms/ui/MarkdownSection.tsx',
] as const;

describe('Wiki root client boundary', () => {
  let graph: ImportGraph;

  beforeAll(() => {
    graph = buildImportGraph({
      projectRoot: repositoryRoot,
      tsconfigPath: 'apps/wiki/tsconfig.json',
      sourceRoots: ['apps/wiki/src'],
    });
  }, 15_000);

  it('keeps route-owned modal views and Markdown out of the root layout', () => {
    const closure = collectStaticRuntimeClosure(graph, rootLayout);
    const runtimeImportViolations = closure.edges
      .filter(({ specifier }) => forbiddenRuntimePackages.has(specifier))
      .map((edge) => (
        `${projectRelativePath(graph, edge.from)}:${edge.line} -> ${edge.specifier}`
      ));
    const runtimeFileViolations = [...closure.files]
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => routeOwnedRuntimeFiles.includes(
        file as (typeof routeOwnedRuntimeFiles)[number],
      ))
      .sort();

    expect(runtimeImportViolations).toEqual([]);
    expect(runtimeFileViolations).toEqual([]);
  });
});

function collectStaticRuntimeClosure(
  graph: ImportGraph,
  entryFile: string,
): Readonly<{
  edges: readonly ImportEdge[];
  files: ReadonlySet<string>;
}> {
  const files = new Set<string>();
  const edges: ImportEdge[] = [];
  const pending = [path.resolve(repositoryRoot, entryFile)];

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
