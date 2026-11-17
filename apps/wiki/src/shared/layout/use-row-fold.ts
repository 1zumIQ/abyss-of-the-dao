'use client';

import { type RefObject, useLayoutEffect, useRef, useState } from 'react';

type RowFoldOptions = Readonly<{
  /** The custom property on the set that names how many rows it shows folded (2 when unset). */
  rowsProperty: string;
  /** The set's items, in order. */
  itemSelector: string;
  /** The token that opens the folded items; it must end the last allowed row. */
  moreSelector: string;
  /** The items' identity: a new identity lays every item out again before folding. */
  identity: string;
  open: boolean;
}>;

type RowFold<T extends HTMLElement> = Readonly<{
  ref: RefObject<T | null>;
  /** `undefined` while measuring, `null` when every item fits, else how many items show folded. */
  limit: number | null | undefined;
}>;

/** Rows the set shows before it folds, read from its rows property (2 by default). */
function foldRows(set: HTMLElement, property: string): number {
  const value = Number.parseInt(getComputedStyle(set).getPropertyValue(property), 10);
  return Number.isFinite(value) && value > 0 ? value : 2;
}

/** How far apart two tokens' centres may be and still share a row. */
const ROW_TOLERANCE_PX = 4;

/** A token's vertical centre: tokens of one row share it, whatever wraps them. */
function centre(item: HTMLElement): number {
  return item.offsetTop + item.offsetHeight / 2;
}

/** The rows the set's laid-out items fall on, as their centres, top first. */
function rowCentres(items: readonly HTMLElement[]): number[] {
  const rows: number[] = [];
  for (const value of items.map(centre).sort((a, b) => a - b)) {
    if (rows.length === 0 || value - rows.at(-1)! > ROW_TOLERANCE_PX) rows.push(value);
  }
  return rows;
}

/**
 * Folds a wrapping set of tokens after a number of rows, measured from the
 * layout: every item is laid out once, the fold falls before the first item
 * past the last allowed row, and a slot is given back whenever the more token
 * would start a row of its own. The fold belongs to the width, fonts and items
 * it was measured for, so a resize, a font that finishes loading or new items
 * measure again.
 */
export function useRowFold<T extends HTMLElement>({
  rowsProperty,
  itemSelector,
  moreSelector,
  identity,
  open,
}: RowFoldOptions): RowFold<T> {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(0);
  // Fonts that load after a measurement change every token's width but not the set's.
  const [fontLoads, setFontLoads] = useState(0);
  const measureKey = `${width}\u0001${fontLoads}\u0001${identity}`;
  const [fold, setFold] = useState<Readonly<{ key: string; limit: number | null }> | null>(null);
  const limit = fold?.key === measureKey ? fold.limit : undefined;

  useLayoutEffect(() => {
    const set = ref.current;
    if (!set || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      setWidth(Math.round(entry?.contentRect.width ?? 0));
    });
    observer.observe(set);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const fonts = typeof document === 'undefined' ? undefined : document.fonts;
    if (!fonts?.addEventListener) return;
    const remeasure = () => setFontLoads((count) => count + 1);
    fonts.addEventListener('loadingdone', remeasure);
    return () => fonts.removeEventListener('loadingdone', remeasure);
  }, []);

  useLayoutEffect(() => {
    const set = ref.current;
    if (!set) return;
    const rows = foldRows(set, rowsProperty);
    const items = [...set.querySelectorAll<HTMLElement>(itemSelector)];
    if (limit === undefined) {
      const tops = rowCentres(items);
      if (tops.length <= rows) {
        setFold({ key: measureKey, limit: null });
        return;
      }
      const lastTop = tops[rows - 1]!;
      const firstOverflow = items.findIndex((item) => centre(item) - lastTop > ROW_TOLERANCE_PX);
      // Start from every item the allowed rows hold; the pass below gives slots back until the more
      // token ends the last allowed row instead of starting one of its own.
      setFold({ key: measureKey, limit: Math.max(1, firstOverflow) });
      return;
    }
    if (limit === null || open) return;
    // The more token must not start a row of its own; give it one more slot while it does.
    const more = set.querySelector<HTMLElement>(moreSelector);
    const tops = rowCentres([...items.filter((item) => !item.hidden), ...(more ? [more] : [])]);
    if (tops.length > rows && limit > 1) setFold({ key: measureKey, limit: limit - 1 });
  }, [itemSelector, limit, measureKey, moreSelector, open, rowsProperty]);

  return { ref, limit };
}
