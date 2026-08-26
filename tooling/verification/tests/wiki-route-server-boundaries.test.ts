import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { beforeAll, describe, expect, it } from 'vitest';

import {
  buildImportGraph,
  projectRelativePath,
  type ImportGraph,
} from '@daoyuan/verification/module-boundaries/graph';

const repositoryRoot = fileURLToPath(new URL('../../../', import.meta.url));
const discordStartRoute = 'apps/wiki/src/app/api/auth/discord/start/route.ts';
const applauseServerRoot = 'apps/wiki/src/modules/catalog/applause/server/';

describe('Wiki route server boundaries', () => {
  let graph: ImportGraph;

  beforeAll(() => {
    graph = buildImportGraph({
      projectRoot: repositoryRoot,
      tsconfigPath: 'apps/wiki/tsconfig.json',
      sourceRoots: ['apps/wiki/src'],
    });
  }, 15_000);

  it('keeps the Discord login start route outside the Applause runtime', () => {
    const closure = collectStaticRuntimeFiles(graph, discordStartRoute);
    const violations = [...closure]
      .map((file) => projectRelativePath(graph, file))
      .filter((file) => file.startsWith(applauseServerRoot))
      .sort();

    expect(violations).toEqual([]);
  });
});

function collectStaticRuntimeFiles(
  graph: ImportGraph,
  entryFile: string,
): ReadonlySet<string> {
  const files = new Set<string>();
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
      if (
        !edge.typeOnly
        && !edge.dynamic
        && edge.to !== null
        && graph.nodes.has(edge.to)
        && !files.has(edge.to)
      ) {
        pending.push(edge.to);
      }
    }
  }

  return files;
}
