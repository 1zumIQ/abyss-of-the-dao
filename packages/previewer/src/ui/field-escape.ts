/** The enclosing Radix layer sees Escape in capture, before the field can handle it. */
export function fieldHandlesEscape({ target, isComposing }: KeyboardEvent): boolean {
  return isComposing || (target instanceof HTMLElement && (
    target.getAttribute('aria-keyshortcuts') === 'Escape'
    || (target.getAttribute('role') === 'combobox' && target.getAttribute('aria-expanded') === 'true')
  ));
}
