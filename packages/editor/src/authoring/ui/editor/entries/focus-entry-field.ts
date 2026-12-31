import type { RefObject } from 'react';

import type { EditorTextPosition } from '@daoyuan/editor/authoring/domain';

import { focusEditorElement, focusTextPosition } from '../navigation';
import type { WorldbookFieldsHandle } from './kinds/EntryFields';

/**
 * Focuses a field of an entry form by its element ID, at a text position when
 * the field holds text. The content is focused through its form, which first
 * leaves the preview or diff view.
 */
export function focusEntryField(
  idPrefix: string,
  fieldId: string | null,
  position: EditorTextPosition | null,
  worldbookFieldsRef: RefObject<WorldbookFieldsHandle | null>,
): void {
  if (fieldId === `${idPrefix}-worldbook-content`) {
    worldbookFieldsRef.current?.focusContent(position);
    return;
  }
  const target = fieldId ? document.getElementById(fieldId) : null;
  if (target instanceof HTMLTextAreaElement && position) {
    focusTextPosition(target, position);
    return;
  }
  focusEditorElement(fieldId);
}
