import type { PortraitAsset } from '@daoyuan/catalog/character/domain';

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
