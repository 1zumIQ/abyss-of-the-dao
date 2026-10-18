export interface ImageProviderContext {
  readText(url: URL): Promise<string>;
}

export type ImageProviderSourceKind = 'external' | 'managed';

export interface ImageProvider {
  sourceKind: ImageProviderSourceKind;
  matches(sourceUrl: URL): boolean;
  resolveSourceUrl(sourceUrl: URL, context: ImageProviderContext): Promise<URL>;
}

export interface ResolvedImageProviderSource {
  sourceKind: ImageProviderSourceKind;
  url: URL;
}
