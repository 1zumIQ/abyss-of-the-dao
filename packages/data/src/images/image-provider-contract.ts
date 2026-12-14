import type * as Effect from 'effect/Effect';

export interface ImageProviderContext {
  readText(url: URL): Promise<string>;
}

type ImageProviderSourceKind = 'external' | 'managed';

export interface ImageProvider {
  sourceKind: ImageProviderSourceKind;
  matches(sourceUrl: URL): boolean;
  resolveSourceUrl(sourceUrl: URL, context: ImageProviderContext): Effect.Effect<URL, unknown>;
}

export interface ResolvedImageProviderSource {
  sourceKind: ImageProviderSourceKind;
  url: URL;
}
