import { TERM_TAG } from './dom-attributes';

/**
 * Boundary policy for normalized text snapshots.
 * Transparent boundaries may merge into one matchable run; semantic/forced-break split runs.
 */

export type SnapshotBoundaryKind = 'transparent' | 'semantic' | 'forced-break';

/** SillyTavern's stream-fade wrapper of one text segment. A bare span is not one. */
export function isStreamTextSegment(element: Element): boolean {
  return element.tagName.toLowerCase() === 'span' && element.classList.contains('text_segment');
}

/**
 * Classify the boundary introduced by entering/leaving an element relative to surrounding text.
 * Returns undefined when the element is a transparent pass-through that does not introduce a boundary:
 * a stream wrapper, or a term host, so a re-snapshot keeps its coordinates after an apply.
 */
export function classifyElementBoundary(element: Element): SnapshotBoundaryKind | undefined {
  const tagName = element.tagName.toLowerCase();
  if (tagName === 'br') return 'forced-break';
  if (tagName === TERM_TAG || isStreamTextSegment(element)) return undefined;
  // Every other host, inline ones (em, strong, a, code, …) included: do not match across them.
  return 'semantic';
}

export function strongerBoundary(
  left: SnapshotBoundaryKind,
  right: SnapshotBoundaryKind,
): SnapshotBoundaryKind {
  const rank: Record<SnapshotBoundaryKind, number> = {
    transparent: 0,
    semantic: 1,
    'forced-break': 2,
  };
  return rank[left] >= rank[right] ? left : right;
}
