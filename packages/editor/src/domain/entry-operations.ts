import {
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
  type WorkshopAddedEntry,
  type WorkshopEntityEntryKind,
} from '@daoyuan/domain/entry-content/facts';
import {
  parseWorkshopEntryPatchPointer,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
} from '@daoyuan/domain/entry-patch';
import type { WorkshopDraftEntry as KindedDraftEntry } from '@daoyuan/domain/entry-content';

/** The entry kinds of the current entry-content version. */
type WorkshopEntryKind = KindedDraftEntry['type'];

/**
 * Whether an entry adds a Worldbook or Character entity, whose body the
 * Editor reads. An entity replacement has no body of its own: its target
 * keeps the one its owner published.
 */
export function isAddedEntityEntry<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entry: Entry,
): entry is Extract<WorkshopAddedEntry<Entry>, Readonly<{ type: WorkshopEntityEntryKind }>> & Entry {
  return !isWorkshopReplacementEntry(entry) && isWorkshopEntityEntry(entry);
}

/** An entry whose body the Editor reads: every addition. */
export function isAddedEntry<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entry: Entry,
): entry is WorkshopAddedEntry<Entry> & Entry {
  return !isWorkshopReplacementEntry(entry);
}

type PatchImage = { [key: string]: WorkshopEntryPatchJson };

function isPatchImage(value: WorkshopEntryPatchJson | undefined): value is PatchImage {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function namesAsset(value: WorkshopEntryPatchJson | undefined, assetId: string): boolean {
  return isPatchImage(value) && value.assetId === assetId;
}

function withoutAssetImages(list: WorkshopEntryPatchJson | undefined, assetId: string): WorkshopEntryPatchJson | undefined {
  return Array.isArray(list) ? list.filter((image) => !namesAsset(image, assetId)) : list;
}

/**
 * A patch without the images that name one of the declaring Draft's assets,
 * for deleting that asset: an operation that adds or replaces only that image
 * is dropped, and image lists lose it. A patch image always names an asset,
 * so the image cannot stay without one.
 */
export function withoutPatchAssetImages(
  patch: readonly WorkshopEntryPatchOperation[],
  assetId: string,
): WorkshopEntryPatchOperation[] {
  const next: WorkshopEntryPatchOperation[] = [];
  for (const operation of patch) {
    if (!('value' in operation) || operation.op === 'test') {
      next.push(operation);
      continue;
    }
    const tokens = parseWorkshopEntryPatchPointer(operation.path) ?? [];
    if (tokens.length === 0 && isPatchImage(operation.value) && 'images' in operation.value) {
      next.push({ ...operation, value: { ...operation.value, images: withoutAssetImages(operation.value.images, assetId)! } });
    } else if (tokens[0] === 'images' && tokens.length === 1) {
      next.push({ ...operation, value: withoutAssetImages(operation.value, assetId)! });
    } else if (tokens[0] === 'images' && tokens.length === 2 && namesAsset(operation.value, assetId)) {
      continue;
    } else {
      next.push(operation);
    }
  }
  return next;
}
