/** Only recent decodes help the next view. Reads during React render stay pure. */
const MAX_HANDOFFS = 256;
const decodedResourcesBySource = new Map<string, string>();

export function recordDecodedImageHandoff(sourceUrl: string, resourceUrl: string): void {
  const source = sourceUrl.trim();
  const resource = resourceUrl.trim();
  if (!source || !resource || source === resource) return;
  decodedResourcesBySource.delete(source);
  decodedResourcesBySource.set(source, resource);
  if (decodedResourcesBySource.size > MAX_HANDOFFS) {
    decodedResourcesBySource.delete(decodedResourcesBySource.keys().next().value!);
  }
}

export function decodedImageHandoffFor(sourceUrl: string): string | undefined {
  const source = sourceUrl.trim();
  if (!source) return undefined;
  return decodedResourcesBySource.get(source);
}
