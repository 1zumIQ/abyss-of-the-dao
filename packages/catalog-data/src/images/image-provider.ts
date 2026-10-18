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

export async function resolveImageProviderSource(
  sourceUrl: string,
  context: ImageProviderContext,
): Promise<ResolvedImageProviderSource> {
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
    url: await provider.resolveSourceUrl(parsedSourceUrl, context),
  };
}

export async function resolveImageProviderUrl(
  sourceUrl: string,
  context: ImageProviderContext,
): Promise<URL> {
  return (await resolveImageProviderSource(sourceUrl, context)).url;
}
