import { jsonPointerSegments } from '@daoyuan/schema/json-pointer';
import {
  type EditorTextPosition,
} from '@daoyuan/editor/authoring/domain';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';

export function basicFieldIdForPointer(pointer: string | null): string | null {
  const field = jsonPointerSegments(pointer)[0];
  if (field === 'version') return 'draft-version';
  if (field === 'displayName') return 'draft-display-name';
  if (field === 'summary') return 'draft-summary';
  if (field === 'tags') return 'draft-tags';
  return null;
}

export function relationRegionIdForPointer(pointer: string | null): string | null {
  const root = jsonPointerSegments(pointer)[0];
  if (root === 'dependencies') return 'relation-list-dependencies';
  if (root === 'conflicts') return 'relation-list-conflicts';
  return null;
}

export function entryRegionIdForPointer(pointer: string | null): string | null {
  const root = jsonPointerSegments(pointer)[0];
  if (root === 'entries') return 'entry-browser';
  if (root === 'ordering') return 'entry-order-list';
  return null;
}

export function assetRegionIdForPointer(pointer: string | null): string | null {
  const [root, collection] = jsonPointerSegments(pointer);
  if (root === 'assets') return 'asset-library-title';
  if (root === 'ordering' && collection === 'styleOrder') return 'style-order-list';
  return null;
}

/** The entry body path of a Draft entry pointer. */
export function entryContentPathForPointer(pointer: string): readonly string[] {
  const path = jsonPointerSegments(pointer);
  return path[0] === 'content' ? path.slice(1) : path;
}

export function textOffsetAtPosition(text: string, position: EditorTextPosition): number {
  const lines = text.split('\n');
  const lineIndex = Math.min(position.line - 1, Math.max(lines.length - 1, 0));
  let offset = 0;
  for (let index = 0; index < lineIndex; index += 1) {
    offset += (lines[index]?.length ?? 0) + 1;
  }
  const line = lines[lineIndex] ?? '';
  return offset + Math.min(position.column - 1, line.length);
}

export function focusEditorElement(elementId: string | null): void {
  if (!elementId) return;
  const target = document.getElementById(elementId);
  if (!(target instanceof HTMLElement)) return;
  for (let ancestor = target.parentElement; ancestor; ancestor = ancestor.parentElement) {
    if (ancestor instanceof HTMLDetailsElement) ancestor.open = true;
  }
  target.focus({ preventScroll: true });
  target.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}

export function focusTextPosition(
  textarea: HTMLTextAreaElement | null,
  position: EditorTextPosition | null,
): void {
  if (!textarea || !position) return;
  const offset = textOffsetAtPosition(textarea.value, position);
  textarea.focus({ preventScroll: true });
  textarea.setSelectionRange(offset, offset);
  textarea.scrollIntoView({ block: 'center', behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
}
