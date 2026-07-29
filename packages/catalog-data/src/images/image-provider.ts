import { freeImgImageProvider } from './image-providers/free-img';
import { postimgImageProvider } from './image-providers/postimg';

export interface ImageProviderContext {
  readText(url: URL): Promise<string>;
}

export interface ImageProvider {
  matches(sourceUrl: URL): boolean;
  resolveSourceUrl(sourceUrl: URL, context: ImageProviderContext): Promise<URL>;
}

const IMAGE_PROVIDERS = Object.freeze([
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
