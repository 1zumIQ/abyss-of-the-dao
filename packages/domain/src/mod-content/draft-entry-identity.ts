import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';
import { workshopEntryLocalId } from '@daoyuan/domain/entry-content/facts';

type DraftEntryPlatformIdentity = Readonly<{
  type: WorkshopDraftEntry['type'];
  /** Script entries have no platform-owned local ID; the native ID is a host locator. */
  localId: number | string | null;
}>;

/** Projects the fields whose values are owned by the Workshop platform. */
export function projectDraftEntryPlatformIdentity(
  entry: WorkshopDraftEntry,
): DraftEntryPlatformIdentity {
  return { type: entry.type, localId: workshopEntryLocalId(entry) };
}
