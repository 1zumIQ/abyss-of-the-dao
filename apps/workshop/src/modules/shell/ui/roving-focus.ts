'use client';

export type RovingFocusAxis = 'horizontal' | 'vertical' | 'both';

/**
 * Resolves the next focusable item for one-dimensional APG composite widgets.
 * Home/End are shared by every orientation; arrows wrap within the collection.
 */
export function resolveRovingFocusIndex(
  key: string,
  currentIndex: number,
  itemCount: number,
  axis: RovingFocusAxis,
): number | null {
  if (itemCount <= 0 || currentIndex < 0 || currentIndex >= itemCount) return null;
  if (key === 'Home') return 0;
  if (key === 'End') return itemCount - 1;

  const previous = key === 'ArrowLeft' && axis !== 'vertical'
    || key === 'ArrowUp' && axis !== 'horizontal';
  const next = key === 'ArrowRight' && axis !== 'vertical'
    || key === 'ArrowDown' && axis !== 'horizontal';
  if (!previous && !next) return null;
  return (currentIndex + (previous ? -1 : 1) + itemCount) % itemCount;
}
