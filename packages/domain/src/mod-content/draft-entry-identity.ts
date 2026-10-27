import type { DraftEntryV3 } from './draft';

type DraftEntryPlatformIdentity = Readonly<{
  type: DraftEntryV3['type'];
  /** Script entries have no platform-owned local ID; the native ID is a host locator. */
  localId: number | string | null;
}>;

/** Projects the fields whose values are owned by the Workshop platform. */
export function projectDraftEntryPlatformIdentity(
  entry: DraftEntryV3,
): DraftEntryPlatformIdentity {
  if (entry.type === 'script') return { type: entry.type, localId: null };
  if (entry.type === 'regex') {
    return { type: entry.type, localId: entry.content.id };
  }
  return {
    type: entry.type,
    localId: entry.content.worldbook.id,
  };
}
