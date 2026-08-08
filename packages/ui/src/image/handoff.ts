const decodedResourcesBySource = new Map<string, string>();

export function recordDecodedImageHandoff(sourceUrl: string, resourceUrl: string): void {
  const source = sourceUrl.trim();
  const resource = resourceUrl.trim();
  if (!source || !resource || source === resource) return;
  decodedResourcesBySource.set(source, resource);
}

export function decodedImageHandoffFor(sourceUrl: string): string | undefined {
  const source = sourceUrl.trim();
  if (!source) return undefined;
  return decodedResourcesBySource.get(source);
}
