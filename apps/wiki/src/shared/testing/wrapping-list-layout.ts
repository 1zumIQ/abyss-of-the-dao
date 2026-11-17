/** How far apart the faked rows sit. */
const ROW_HEIGHT_PX = 30;

/**
 * Fakes the layout a browser gives a wrapping list of tokens, which jsdom
 * lacks: a list's shown items wrap `perRow` to a row. Anything inside a list
 * item measures as that item, so a token's button and its item share a row.
 * Returns the function that restores the real `offsetTop`.
 */
export function fakeWrappingListLayout(perRow: number): () => void {
  const offsetTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop')!;
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get(this: HTMLElement) {
      const item = this.closest('li');
      const list = item?.parentElement;
      if (!item || !list) return 0;
      const shown = [...list.children].filter((child) => !(child as HTMLElement).hidden);
      return Math.floor(shown.indexOf(item) / perRow) * ROW_HEIGHT_PX;
    },
  });
  return () => Object.defineProperty(HTMLElement.prototype, 'offsetTop', offsetTop);
}
