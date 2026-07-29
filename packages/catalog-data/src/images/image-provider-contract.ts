export interface ImageProviderContext {
  readText(url: URL): Promise<string>;
}

export interface ImageProvider {
  matches(sourceUrl: URL): boolean;
  resolveSourceUrl(sourceUrl: URL, context: ImageProviderContext): Promise<URL>;
}
