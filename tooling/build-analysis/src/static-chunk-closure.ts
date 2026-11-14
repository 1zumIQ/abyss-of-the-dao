import type { ImportGraph } from '@daoyuan/build-analysis/import-graph';

export type StaticChunk = Readonly<{
  fileName: string;
  imports: readonly string[];
  modules: Readonly<Record<string, unknown>>;
}>;

export function findStaticClosureModule(
  entries: readonly StaticChunk[],
  resolveChunk: (fileName: string) => StaticChunk | undefined,
  predicate: (moduleId: string) => boolean,
): string | undefined {
  const pendingChunks = [...entries];
  const visitedChunks = new Set<string>();
  while (pendingChunks.length > 0) {
    const chunk = pendingChunks.pop()!;
    if (visitedChunks.has(chunk.fileName)) continue;
    visitedChunks.add(chunk.fileName);

    const matchingModule = Object.keys(chunk.modules).find(predicate);
    if (matchingModule !== undefined) return matchingModule;

    for (const importedFile of chunk.imports) {
      const importedChunk = resolveChunk(importedFile);
      if (importedChunk !== undefined) pendingChunks.push(importedChunk);
    }
  }
  return undefined;
}

/** Source reachability identifies client boundaries; emitted chunks determine
 * their actual initial payload, including bundler-created shared dependencies. */
export function clientChunksForRoutes(
  graph: ImportGraph,
  roots: readonly string[],
  chunks: readonly StaticChunk[],
): readonly StaticChunk[] {
  const pending = [...roots];
  const visited = new Set<string>();
  const clientEntries = new Set<string>();
  while (pending.length > 0) {
    const moduleId = pending.pop()!.replace(/\.d\.([cm]?)ts$/u, '.$1js');
    if (visited.has(moduleId)) continue;
    visited.add(moduleId);
    const node = graph.nodes.get(moduleId);
    if (!node) throw new Error(`Missing route source in import graph: ${moduleId}`);
    if (node.directives.has('use client')) {
      clientEntries.add(moduleId);
      continue;
    }
    for (const edge of node.imports) {
      if (!edge.typeOnly && !edge.dynamic && edge.to !== null) pending.push(edge.to);
    }
  }
  const entries = chunks.filter(chunk => Object.keys(chunk.modules).some(
    moduleId => clientEntries.has(moduleId.split('?', 1)[0]!),
  ));
  if (entries.length === 0) {
    throw new Error(`No emitted client entries for route sources: ${roots.join(', ')}`);
  }
  return entries;
}

export function isBundledPackage(moduleId: string, name: string): boolean {
  // The nested node_modules path is present in both pnpm and hoisted installs.
  return moduleId.includes(`/node_modules/${name}/`);
}
