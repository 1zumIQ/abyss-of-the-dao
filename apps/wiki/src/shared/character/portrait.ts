import type { PortraitAsset } from '@daoyuan/content/character/domain/contracts';
import type { DecodedImageHandoff, ImageSource } from '@daoyuan/ui/image';

export type { DecodedImageHandoff };

export function toWikiPortraitSource(
  portrait: Pick<PortraitAsset, keyof ImageSource> | undefined,
): ImageSource | undefined {
  if (!portrait) return undefined;
  return {
    url: portrait.url,
    width: portrait.width,
    height: portrait.height,
    blurDataURL: portrait.blurDataURL,
  };
}

export function decodedImageHandoffFrom(
  sourceUrl: string | undefined,
  image: HTMLImageElement | null,
): DecodedImageHandoff | undefined {
  const normalizedSourceUrl = sourceUrl?.trim();
  if (!normalizedSourceUrl || !image?.complete || image.naturalWidth <= 0) return undefined;

  const resourceUrl = (image.currentSrc || image.src).trim();
  return resourceUrl ? { sourceUrl: normalizedSourceUrl, resourceUrl } : undefined;
}
