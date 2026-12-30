'use client';

import { type AnimationEvent, type CSSProperties, type RefObject, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

import { animationsSettled } from './animations-settled';

type RowFoldOptions = Readonly<{
  /** The custom property on the set that names how many rows it shows folded (2 when unset). */
  rowsProperty: string;
  /** The set's items, in order. */
  itemSelector: string;
  /** The token that opens the folded items; it must end the last allowed row. */
  moreSelector: string;
  /** The items' text, in order: new items are laid out again before folding. */
  items: readonly string[];
}>;

type RowFold<T extends HTMLElement> = Readonly<{
  ref: RefObject<T | null>;
  open: boolean;
  /** How many items wait behind the more token; 0 while measuring and when every item fits. */
  hiddenCount: number;
  toggle: () => void;
  /** What the set's styles select on, beside its `ref`. */
  setProps: Readonly<{
    'data-measured': 'true' | undefined;
    'data-open': 'true' | undefined;
    /** Opening reveals the folded items once, not on every re-show; see animationsSettled. */
    'data-revealing': 'true' | undefined;
    onAnimationEnd: ((event: AnimationEvent<T>) => void) | undefined;
  }>;
  /** The fold of the item at an index; `--k` is its place in the reveal. */
  itemProps: (index: number) => Readonly<{
    'data-folded': 'true' | undefined;
    hidden: boolean;
    style: CSSProperties;
  }>;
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
 * measure again. The first measurement waits for the observer to report the
 * width, before the first paint: the browser has laid the set out by then, so
 * a mounting page or modal is not made to lay out early. It opens in place: the hook also keeps whether the set is open
 * and gives the attributes its styles read, so callers own only their markup.
 */
export function useRowFold<T extends HTMLElement>({
  rowsProperty,
  itemSelector,
  moreSelector,
  items: texts,
}: RowFoldOptions): RowFold<T> {
  const ref = useRef<T>(null);
  const [open, setOpen] = useState(false);
  const [revealing, setRevealing] = useState(false);
  const identity = texts.join('\u0000');
  // Null until the observer reports it.
  const [width, setWidth] = useState<number | null>(() => (typeof ResizeObserver === 'undefined' ? 0 : null));
  // Fonts that load after a measurement change every token's width but not the set's.
  const [fontLoads, setFontLoads] = useState(0);
  const measureKey = `${width}\u0001${fontLoads}\u0001${identity}`;
  const [fold, setFold] = useState<Readonly<{ key: string; limit: number | null }> | null>(null);
  // A single item always fits, whatever its width.
  const limit = texts.length <= 1 ? null : fold?.key === measureKey ? fold.limit : undefined;

  useLayoutEffect(() => {
    const set = ref.current;
    if (!set || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      // Commit before the paint that follows this report.
      flushSync(() => setWidth(Math.round(entry?.contentRect.width ?? 0)));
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
    if (!set || width === null || limit === null) return;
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
    if (open) return;
    // The more token must not start a row of its own; give it one more slot while it does.
    const more = set.querySelector<HTMLElement>(moreSelector);
    const tops = rowCentres([...items.filter((item) => !item.hidden), ...(more ? [more] : [])]);
    if (tops.length > rows && limit > 1) setFold({ key: measureKey, limit: limit - 1 });
  }, [itemSelector, limit, measureKey, moreSelector, open, rowsProperty, width]);

  const folded = (index: number) => typeof limit === 'number' && index >= limit;
  return {
    ref,
    open,
    hiddenCount: typeof limit === 'number' ? texts.length - limit : 0,
    toggle: () => {
      setRevealing(!open);
      setOpen(!open);
    },
    setProps: {
      'data-measured': limit === undefined ? undefined : 'true',
      'data-open': open ? 'true' : undefined,
      'data-revealing': revealing ? 'true' : undefined,
      onAnimationEnd: revealing ? (event) => {
        if (animationsSettled(event.currentTarget)) setRevealing(false);
      } : undefined,
    },
    itemProps: (index) => ({
      'data-folded': folded(index) ? 'true' : undefined,
      hidden: !open && folded(index),
      style: { '--k': typeof limit === 'number' ? Math.max(0, index - limit) : 0 } as CSSProperties,
    }),
  };
}
