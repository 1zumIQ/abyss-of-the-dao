import type { ImageProvider, ImageProviderContext } from './image-provider-contract';
import { freeImgImageProvider } from './image-providers/free-img';
import { postimgImageProvider } from './image-providers/postimg';

const IMAGE_PROVIDERS: readonly ImageProvider[] = Object.freeze([
  postimgImageProvider,
  freeImgImageProvider,
]);

export async function resolveImageProviderUrl(
  sourceUrl: string,
  context: ImageProviderContext,
): Promise<URL> {
  const parsedSourceUrl = new URL(sourceUrl);
  const provider = IMAGE_PROVIDERS.find((candidate) => candidate.matches(parsedSourceUrl));
  return provider
    ? provider.resolveSourceUrl(parsedSourceUrl, context)
    : parsedSourceUrl;
}
