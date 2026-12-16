import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';
import { isWorkshopReplacementEntry, workshopEntryLocalId } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryResourceReference } from '@daoyuan/domain/entry-content/resource';

type DraftEntryPlatformIdentity = Readonly<{
  type: WorkshopDraftEntry['type'];
  /** Script entries have no platform-owned local ID; the native ID is a host locator. */
  localId: number | string | null;
}>;

/**
 * Projects the fields whose values are owned by the Workshop platform. A
 * replacement has no local ID: its target keeps the one its owner assigned.
 */
export function projectDraftEntryPlatformIdentity(
  entry: WorkshopDraftEntry | WorkshopEntryResourceReference,
): DraftEntryPlatformIdentity {
  return {
    type: entry.type,
    localId: isWorkshopReplacementEntry(entry) ? null : workshopEntryLocalId(entry),
  };
}
