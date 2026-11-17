import type { DraftWorldbookEntityV1 } from '@daoyuan/domain/entry-content/draft-content';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { SubmissionEntryKind } from './behavior';
import { normalizeInteger, normalizeNullableInteger } from './numbers';

function normalizeRecursionDelay(
  value: boolean | number | string,
): boolean | number | string {
  if (typeof value === 'boolean') return value;
  const normalized = normalizeInteger(value);
  if (normalized === 0) return false;
  if (normalized === 1) return true;
  return normalized;
}

function normalizeWorldbook(entry: DraftWorldbookEntityV1['worldbook']): unknown {
  return {
    ...entry,
    insertion_order: normalizeInteger(entry.insertion_order),
    extensions: {
      ...entry.extensions,
      position: normalizeInteger(entry.extensions.position),
      display_index: normalizeInteger(entry.extensions.display_index),
      probability: normalizeInteger(entry.extensions.probability),
      depth: normalizeInteger(entry.extensions.depth),
      selectiveLogic: normalizeInteger(entry.extensions.selectiveLogic),
      group_weight: normalizeInteger(entry.extensions.group_weight),
      delay_until_recursion: normalizeRecursionDelay(entry.extensions.delay_until_recursion),
      scan_depth: normalizeNullableInteger(entry.extensions.scan_depth),
      role: normalizeInteger(entry.extensions.role),
      sticky: normalizeNullableInteger(entry.extensions.sticky),
      cooldown: normalizeNullableInteger(entry.extensions.cooldown),
      delay: normalizeNullableInteger(entry.extensions.delay),
    },
  };
}

/** Worldbook and Character entries share the entity body and its images. */
export const entitySubmissionKind: SubmissionEntryKind<WorkshopEntityEntryKind> = {
  releasedEntry: (entry) => ({
    type: entry.type,
    content: {
      ...entry.content,
      worldbook: normalizeWorldbook(entry.content.worldbook),
      images: entry.content.images.map(({ comment, ...image }) => ({
        ...image,
        ...(comment === undefined || comment.length === 0 ? {} : { comment }),
      })),
    },
  }),
};
