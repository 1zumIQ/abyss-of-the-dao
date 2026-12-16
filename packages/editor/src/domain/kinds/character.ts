import { isWorkshopReplacementEntry, type WorkshopAddedEntry } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';

import type { EditorEntryKind } from './behavior';
import { blankEntity, entitySummary } from './entity';

/**
 * The entry when it adds a Character, the one entry a Quick Character Draft
 * holds. A Character replacement has no body of its own.
 */
export function quickCharacterEntry<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entry: Entry,
): Extract<WorkshopAddedEntry<Entry>, Readonly<{ type: 'character' }>> | null {
  return entry.type === 'character' && !isWorkshopReplacementEntry(entry)
    ? entry as Extract<WorkshopAddedEntry<Entry>, Readonly<{ type: 'character' }>>
    : null;
}

export const characterEditorKind: EditorEntryKind<'character'> = {
  requiresScriptEditing: false,
  labelMaxLength: IMAGE_NAME_MAX_LENGTH,
  create: (creation) => ({ type: 'character', operation: 'add', content: blankEntity(creation) }),
  summary: entitySummary,
  /** Default the current character name while preserving authored keywords. */
  withDerivedFields(entry) {
    const name = entry.content.displayName.trim();
    const keys = new Set(entry.content.worldbook.keys);
    if (name) keys.add(name);
    const nextKeys = [...keys];
    if (
      nextKeys.length === entry.content.worldbook.keys.length
      && nextKeys.every((key, index) => key === entry.content.worldbook.keys[index])
    ) return entry;
    return {
      ...entry,
      content: {
        ...entry.content,
        worldbook: { ...entry.content.worldbook, keys: nextKeys },
      },
    };
  },
};
