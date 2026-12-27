'use client';

import type { ConfigurationSearchHitV1 } from '@daoyuan/previewer/view-model';

/** The enclosing Radix layer sees Escape in capture, before the field can handle it. */
export function fieldHandlesEscape({ target, isComposing }: KeyboardEvent): boolean {
  return isComposing || (target instanceof HTMLElement && (
    target.getAttribute('aria-keyshortcuts') === 'Escape'
    || (target.getAttribute('role') === 'combobox' && target.getAttribute('aria-expanded') === 'true')
  ));
}

export function highlightConfigurationMatch(text: string, match: ConfigurationSearchHitV1['match']) {
  if (!match) return text;
  return (
    <>
      {text.slice(0, match.start)}
      <mark>{text.slice(match.start, match.end)}</mark>
      {text.slice(match.end)}
    </>
  );
}
