import type { PortraitAsset } from '@daoyuan/content/character/domain/contracts';
import type { DecodedImageHandoff, ImageSource } from '@daoyuan/ui/image';

/**
 * A portrait shown at avatar size, or only to readers who opted in, without
 * its placeholder: the base64 hardly compresses and outweighs all else such
 * an entry carries.
 */
export function toWikiAvatarSource(portrait: ImageSource, url = portrait.url): ImageSource {
  return { url, width: portrait.width, height: portrait.height };
}

export function toWikiPortraitSource(
  portrait: Pick<PortraitAsset, keyof ImageSource> | undefined,
): ImageSource | undefined {
  if (!portrait) return undefined;
  return { ...toWikiAvatarSource(portrait), blurDataURL: portrait.blurDataURL };
}

export function decodedImageHandoffFrom(
  sourceUrl: string,
  trigger: HTMLAnchorElement | undefined,
): DecodedImageHandoff | undefined {
  // A character link may also contain a rank badge before its portrait.
  const image = trigger?.querySelector<HTMLImageElement>('img[data-image-layer="thumbnail"]');
  const normalizedSourceUrl = sourceUrl.trim();
  if (!normalizedSourceUrl || !image?.complete || image.naturalWidth <= 0) return undefined;

  const resourceUrl = (image.currentSrc || image.src).trim();
  return resourceUrl ? { sourceUrl: normalizedSourceUrl, resourceUrl } : undefined;
}
