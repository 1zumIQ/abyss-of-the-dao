import type { DraftEntryV1 } from './draft';

export type DraftEntryPlatformIdentity = Readonly<{
  type: DraftEntryV1['type'];
  localId: number | string;
}>;

/** Projects the fields whose values are owned by the Workshop platform. */
export function projectDraftEntryPlatformIdentity(
  entry: DraftEntryV1,
): DraftEntryPlatformIdentity {
  if (entry.type === 'regex') {
    return { type: entry.type, localId: entry.content.id };
  }
  return {
    type: entry.type,
    localId: entry.content.worldbook.id,
  };
}
