import type { PortraitAsset } from '@daoyuan/content/character/domain/contracts';
import type { DecodedImageHandoff } from '@daoyuan/ui/image';

export type { DecodedImageHandoff };

export type WikiPortraitSource = {
  url: string;
  width?: number;
  height?: number;
  blurDataURL?: string;
};

export function toWikiPortraitSource(
  portrait: Pick<PortraitAsset, 'url' | 'width' | 'height' | 'blurDataURL'> | undefined,
): WikiPortraitSource | undefined {
  if (!portrait) return undefined;
  return {
    url: portrait.url,
    width: portrait.width,
    height: portrait.height,
    blurDataURL: portrait.blurDataURL,
  };
}

export function hasWikiPortraitDimensions(
  portrait: WikiPortraitSource | undefined,
): portrait is WikiPortraitSource & { width: number; height: number } {
  if (!portrait) return false;

  const { width, height } = portrait;
  return (
    typeof width === 'number'
    && Number.isFinite(width)
    && width > 0
    && typeof height === 'number'
    && Number.isFinite(height)
    && height > 0
  );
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
