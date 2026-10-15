import { resolve } from 'node:path';

import { buildImportGraph, projectRelativePath } from '@daoyuan/verification/module-boundaries/graph';
import { describe, expect, it } from 'vitest';

const repositoryRoot = process.cwd();
const workshopAppRoot = 'apps/workshop/src/app/';

describe('Workshop Route Handler imports', () => {
  it('keeps App Router adapters off mixed server root barrels', () => {
    const graph = buildImportGraph({
      projectRoot: repositoryRoot,
      tsconfigPath: 'apps/workshop/tsconfig.json',
      sourceRoots: [workshopAppRoot],
    });
    const violations = [...graph.nodes.values()]
      .filter(({ file }) => file.startsWith(resolve(repositoryRoot, workshopAppRoot)))
      .flatMap(({ imports }) => imports)
      .filter(({ typeOnly, specifier }) => (
        !typeOnly && /^@\/(?:modules|platform)\/[^/]+\/server$/u.test(specifier)
      ))
      .map(({ from, specifier }) => `${projectRelativePath(graph, from)} -> ${specifier}`)
      .sort();

    expect(violations).toEqual([]);
  });
});
