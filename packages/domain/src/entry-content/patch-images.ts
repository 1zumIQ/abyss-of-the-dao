import { parseJsonPointer } from '@daoyuan/schema/json-pointer';
import {
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
} from '@daoyuan/domain/entry-patch';

type PatchImage = { [key: string]: WorkshopEntryPatchJson };

function isPatchImage(value: WorkshopEntryPatchJson): value is PatchImage {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Transform image values wherever the patch writes them, including a root
 * replacement and individual asset fields. Returning undefined removes the
 * image from a list or drops the operation that supplies just that image.
 */
export function mapWorkshopEntryPatchImages(
  patch: readonly WorkshopEntryPatchOperation[],
  mapImage: (image: Readonly<PatchImage>) => WorkshopEntryPatchJson | undefined,
): WorkshopEntryPatchOperation[] {
  function mapList(value: WorkshopEntryPatchJson): WorkshopEntryPatchJson {
    if (!Array.isArray(value)) return value;
    return value.map(item => isPatchImage(item) ? mapImage(item) : item)
      .filter(item => item !== undefined);
  }

  const result: WorkshopEntryPatchOperation[] = [];
  for (const operation of patch) {
    if (!('value' in operation)) {
      result.push(operation);
      continue;
    }
    const tokens = parseJsonPointer(operation.path);
    let { value, path } = operation;
    if (tokens?.length === 0 && isPatchImage(value) && 'images' in value) {
      value = { ...value, images: mapList(value.images!) };
    } else if (tokens?.[0] === 'images') {
      const field = tokens[2];
      if (tokens.length === 1) value = mapList(value);
      if (tokens.length === 2 && isPatchImage(value)) {
        const mapped = mapImage(value);
        if (mapped === undefined) continue;
        value = mapped;
      }
      if (tokens.length === 3 && (field === 'assetId' || field === 'url')) {
        const mapped = mapImage({ [field]: value });
        if (mapped === undefined) continue;
        if (isPatchImage(mapped)) {
          const key = 'url' in mapped ? 'url' : field;
          path = `/images/${tokens[1]}/${key}`;
          value = mapped[key]!;
        }
      }
    }
    result.push({ ...operation, value, path });
  }
  return result;
}

/** The declaring package's assets that an authored patch names, in document order. */
export function workshopEntryPatchAssetIds(patch: readonly WorkshopEntryPatchOperation[]): string[] {
  const assetIds: string[] = [];
  mapWorkshopEntryPatchImages(patch, (image) => {
    if (typeof image.assetId === 'string') assetIds.push(image.assetId);
    return image;
  });
  return assetIds;
}

/**
 * Check provenance on the independently evaluated body, so copies and moves
 * are judged by the resource they retain. Metadata and position may change.
 */
export function authoredPatchImageFailure(
  original: WorkshopEntryPatchJson,
  result: WorkshopEntryPatchJson,
  assets?: Readonly<{ patch: readonly WorkshopEntryPatchOperation[]; ids: ReadonlySet<string> }>,
) {
  if (!isPatchImage(result) || !Array.isArray(result.images)) return null;
  const originals = isPatchImage(original) && Array.isArray(original.images) ? original.images : [];
  const urls = new Set(originals.flatMap(image => isPatchImage(image) && typeof image.url === 'string' ? [image.url] : []));
  let missing: { reason: 'asset-missing'; pointer: string; assetId: string } | undefined;
  for (const [index, image] of result.images.entries()) {
    if (isPatchImage(image) && image.assetId === null) continue;
    const pointer = `/images/${index}`;
    if (isPatchImage(image) && typeof image.assetId === 'string') {
      if (assets && !assets.ids.has(image.assetId)) missing ??= { reason: 'asset-missing', pointer, assetId: image.assetId };
    } else if (!isPatchImage(image) || typeof image.url !== 'string' || !urls.has(image.url)) {
      return { reason: 'image-provenance', pointer } as const;
    }
  }
  if (!assets || missing) return missing ?? null;
  for (const assetId of workshopEntryPatchAssetIds(assets.patch)) {
    if (!assets.ids.has(assetId)) return { reason: 'asset-missing', pointer: '', assetId } as const;
  }
  return null;
}
