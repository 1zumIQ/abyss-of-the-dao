export type StaticChunk = Readonly<{
  fileName: string;
  imports: readonly string[];
  modules: Readonly<Record<string, unknown>>;
}>;

export function findStaticClosureModule(
  entry: StaticChunk,
  resolveChunk: (fileName: string) => StaticChunk | undefined,
  predicate: (moduleId: string) => boolean,
): string | undefined {
  const pendingChunks = [entry];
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
