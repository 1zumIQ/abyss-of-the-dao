import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { buildImportGraph, type ImportGraph } from '@daoyuan/verification/module-boundaries/graph';

const root = fileURLToPath(new URL('../../../', import.meta.url));

function runtimeFiles(graph: ImportGraph, entry: string): string[] {
  const visited = new Set<string>();
  const pending = [path.join(root, entry)];
  while (pending.length) {
    const file = pending.pop()!;
    if (visited.has(file)) continue;
    visited.add(file);
    const node = graph.nodes.get(file);
    if (!node) throw new Error(`Missing graph node: ${file}`);
    for (const edge of node.imports) {
      if (!edge.typeOnly && edge.to) pending.push(edge.to);
    }
  }
  return [...visited];
}

describe('game version metadata boundary', () => {
  it('keeps the shared character Regex protocol independent of codecs and data loaders', () => {
    const entry = 'packages/catalog/src/embed/protocol/workshop-character-regex-contract.ts';
    const graph = buildImportGraph({
      projectRoot: root,
      sourceRoots: ['packages/catalog/src/versioning', path.dirname(entry)],
    });
    const files = runtimeFiles(graph, entry);
    expect(files.every((file) => file === path.join(root, entry)
      || file.startsWith(path.join(root, 'packages/catalog/src/versioning/')))).toBe(true);
    const externalImports = files.flatMap((file) => graph.nodes.get(file)!.imports)
      .filter((edge) => !edge.typeOnly && !edge.to)
      .map((edge) => edge.specifier);
    expect(externalImports).toEqual([]);
  });
});
