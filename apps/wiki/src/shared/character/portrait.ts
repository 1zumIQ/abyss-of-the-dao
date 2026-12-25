import type { PortraitAsset } from '@daoyuan/content/character/domain/contracts';
import type { DecodedImageHandoff, ImageSource } from '@daoyuan/ui/image';

export type { DecodedImageHandoff };

/**
 * A portrait shown at avatar size, or only to readers who opted in, without
 * its placeholder: the base64 hardly compresses and outweighs all else such
 * an entry carries.
 */
export function toWikiAvatarSource({ url, width, height }: ImageSource): ImageSource {
  return { url, width, height };
}

export function toWikiPortraitSource(
  portrait: Pick<PortraitAsset, keyof ImageSource> | undefined,
): ImageSource | undefined {
  if (!portrait) return undefined;
  return { ...toWikiAvatarSource(portrait), blurDataURL: portrait.blurDataURL };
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
