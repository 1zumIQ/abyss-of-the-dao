import * as Effect from 'effect/Effect';

import type {
  ImageProvider,
  ImageProviderContext,
  ResolvedImageProviderSource,
} from './image-provider-contract';
import { daoyuanCdnImageProvider } from './image-providers/daoyuan-cdn';
import { freeImgImageProvider } from './image-providers/free-img';
import { postimgImageProvider } from './image-providers/postimg';

const IMAGE_PROVIDERS: readonly ImageProvider[] = Object.freeze([
  daoyuanCdnImageProvider,
  postimgImageProvider,
  freeImgImageProvider,
]);

function findImageProvider(sourceUrl: URL): ImageProvider | undefined {
  return IMAGE_PROVIDERS.find((candidate) => candidate.matches(sourceUrl));
}

export function isManagedImageProviderUrl(sourceUrl: string): boolean {
  const parsedSourceUrl = new URL(sourceUrl);
  return findImageProvider(parsedSourceUrl)?.sourceKind === 'managed';
}

export const resolveImageProviderSource = Effect.fn('data.resolve-image-provider-source')(function* (
  sourceUrl: string,
  context: ImageProviderContext,
): Effect.fn.Return<ResolvedImageProviderSource, unknown> {
  const parsedSourceUrl = new URL(sourceUrl);
  const provider = findImageProvider(parsedSourceUrl);
  if (!provider) {
    return {
      sourceKind: 'external',
      url: parsedSourceUrl,
    };
  }
  return {
    sourceKind: provider.sourceKind,
    url: yield* provider.resolveSourceUrl(parsedSourceUrl, context),
  };
});
