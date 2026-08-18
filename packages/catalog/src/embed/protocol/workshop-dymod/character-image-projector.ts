import type {
  WorkshopTavernCharacterImageReferenceV1,
} from '../workshop-tavern';
import type { WorkshopReleaseDocumentV1 } from './contracts';

export type WorkshopCharacterImageProjectionV1 = Readonly<{
  imageAssets: Readonly<Record<string, string>>;
  imagesByEntryId: ReadonlyMap<
    string,
    readonly WorkshopTavernCharacterImageReferenceV1[]
  >;
}>;

export function resolveWorkshopReleaseAssetUrlV1(
  contentBaseUrl: string,
  pathname: string,
): string {
  const url = new URL(pathname, contentBaseUrl).toString();
  if (url !== `${contentBaseUrl}${pathname}`) {
    throw new TypeError('Workshop Character image URL is not canonical');
  }
  return url;
}

export function projectWorkshopCharacterImagesV1(
  document: WorkshopReleaseDocumentV1,
  resolveAssetUrl: (
    assetId: string,
    asset: WorkshopReleaseDocumentV1['assets'][string],
  ) => string,
): WorkshopCharacterImageProjectionV1 {
  const imageAssets: Record<string, string> = {};
  const imagesByEntryId = new Map<
    string,
    readonly WorkshopTavernCharacterImageReferenceV1[]
  >();

  const addImage = (
    assetId: string,
    theme: string,
    comment?: string,
  ): WorkshopTavernCharacterImageReferenceV1 => {
    const asset = document.assets[assetId];
    if (!asset) {
      throw new TypeError('Workshop Character image asset is unavailable');
    }
    const url = resolveAssetUrl(assetId, asset);
    const prior = imageAssets[assetId];
    if (prior !== undefined && prior !== url) {
      throw new TypeError('Workshop Character image asset URL is contradictory');
    }
    imageAssets[assetId] = url;
    return Object.freeze({
      assetId,
      theme,
      ...(comment === undefined ? {} : { comment }),
    });
  };

  for (const [entryId, entry] of Object.entries(document.entries)) {
    if (entry.type !== 'character') continue;
    const images: WorkshopTavernCharacterImageReferenceV1[] = [];
    if (entry.content.portrait !== undefined) {
      images.push(addImage(entry.content.portrait, 'default'));
    }
    for (const variant of entry.content.portraitVariants) {
      images.push(addImage(variant.image, variant.id, variant.label));
    }
    imagesByEntryId.set(entryId, Object.freeze(images));
  }

  return Object.freeze({
    imageAssets: Object.freeze(imageAssets),
    imagesByEntryId,
  });
}
