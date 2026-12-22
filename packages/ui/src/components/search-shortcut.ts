'use client';

import { useEffect, type RefObject } from 'react';

/** Whether a key press belongs to text being typed. */
export function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && (target.isContentEditable || target.closest('input, textarea, select, [contenteditable="true"]') !== null);
}

/** Whether a key press is `/`, the shortcut the search fields show, pressed outside text and without a modifier. */
export function isSearchShortcut(
  event: Readonly<Pick<KeyboardEvent, 'altKey' | 'ctrlKey' | 'defaultPrevented' | 'key' | 'metaKey' | 'target'>>,
): boolean {
  return event.key === '/'
    && !event.defaultPrevented
    && !event.altKey
    && !event.ctrlKey
    && !event.metaKey
    && !isTypingTarget(event.target);
}

/** `/` focuses the page's search field from anywhere on the page; presses inside a dialog stay with the dialog. */
export function useSearchShortcut(field: RefObject<HTMLInputElement | null>): void {
  useEffect(() => {
    const focusOnSlash = (event: KeyboardEvent) => {
      if (!field.current || !isSearchShortcut(event)) return;
      if (event.target instanceof Element && event.target.closest('[role="dialog"]')) return;
      event.preventDefault();
      field.current.focus();
    };
    document.addEventListener('keydown', focusOnSlash);
    return () => document.removeEventListener('keydown', focusOnSlash);
  }, [field]);
}
