/** The existing mount-owned marker is retained as part of the overlay DOM contract. */
export const MODAL_ESCAPE_OWNER_ATTRIBUTE = 'data-dao-term-popover-open';

/** A mounted overlay or an earlier handler owns Escape before the underlying frame. */
export function shouldDeferModalEscapeToOverlay(
  event: Pick<KeyboardEvent, 'defaultPrevented'>,
  doc: ParentNode = document,
): boolean {
  return event.defaultPrevented
    || doc.querySelector(`[${MODAL_ESCAPE_OWNER_ATTRIBUTE}]`) !== null;
}
