import type { DraftEntryV1 } from './draft';

export type DraftEntryPlatformIdentity = Readonly<{
  type: DraftEntryV1['type'];
  localId: number | string;
  variantIds: readonly string[];
}>;

/** Projects the fields whose values are owned by the Workshop platform. */
export function projectDraftEntryPlatformIdentity(
  entry: DraftEntryV1,
): DraftEntryPlatformIdentity {
  if (entry.type === 'regex') {
    return { type: entry.type, localId: entry.content.id, variantIds: [] };
  }
  if (entry.type === 'worldbook') {
    return { type: entry.type, localId: entry.content.id, variantIds: [] };
  }
  return {
    type: entry.type,
    localId: entry.content.worldbook.id,
    variantIds: entry.content.portraitVariants.map(({ id }) => id).sort(),
  };
}
