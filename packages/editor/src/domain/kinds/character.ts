import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import { WORKSHOP_IMAGE_NAME_MAX_LENGTH } from '@daoyuan/domain/entry-content/kind-content';

import type { EditorEntryKind } from './behavior';
import { blankEntity, entitySummary } from './entity';

/** The entry when it is a Character entry, the one entry a Quick Character Draft holds. */
export function quickCharacterEntry<Entry extends Readonly<{ type: WorkshopEntryKind }>>(
  entry: Entry,
): Extract<Entry, Readonly<{ type: 'character' }>> | null {
  return entry.type === 'character' ? entry as Extract<Entry, Readonly<{ type: 'character' }>> : null;
}

export const characterEditorKind: EditorEntryKind<'character'> = {
  requiresScriptEditing: false,
  labelMaxLength: WORKSHOP_IMAGE_NAME_MAX_LENGTH,
  create: (creation) => ({ type: 'character', content: blankEntity(creation) }),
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
