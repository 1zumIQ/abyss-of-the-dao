/**
 * Boundary policy for normalized text snapshots.
 * Transparent boundaries may merge into one matchable run; semantic/forced-break split runs.
 */

export type SnapshotBoundaryKind = 'transparent' | 'semantic' | 'forced-break';

const TRANSPARENT_INLINE_TAGS = new Set([
  'span',
]);

const TRANSPARENT_CLASS_TOKENS = new Set([
  'text_segment',
]);

const FORCED_BREAK_TAGS = new Set([
  'br',
]);

const BLOCK_LIKE_TAGS = new Set([
  'address',
  'article',
  'aside',
  'blockquote',
  'dd',
  'div',
  'dl',
  'dt',
  'fieldset',
  'figcaption',
  'figure',
  'footer',
  'form',
  'h1',
  'h2',
  'h3',
  'h4',
  'h5',
  'h6',
  'header',
  'hr',
  'li',
  'main',
  'nav',
  'ol',
  'p',
  'pre',
  'section',
  'table',
  'tbody',
  'td',
  'tfoot',
  'th',
  'thead',
  'tr',
  'ul',
]);

/** Own term hosts are transparent so re-snapshot keeps coordinates after apply. */
const WIDGET_TRANSPARENT_TAGS = new Set([
  'dao-term',
]);

export function isTransparentHostElement(element: Element): boolean {
  const tagName = element.tagName.toLowerCase();
  if (WIDGET_TRANSPARENT_TAGS.has(tagName)) {
    return true;
  }

  if (!TRANSPARENT_INLINE_TAGS.has(tagName)) {
    return false;
  }

  for (const token of element.classList) {
    if (TRANSPARENT_CLASS_TOKENS.has(token)) {
      return true;
    }
  }

  // Bare spans are not automatically transparent; only stream-fade wrappers are.
  return false;
}

export function isForcedBreakElement(element: Element): boolean {
  return FORCED_BREAK_TAGS.has(element.tagName.toLowerCase());
}

export function isBlockLikeElement(element: Element): boolean {
  return BLOCK_LIKE_TAGS.has(element.tagName.toLowerCase());
}

/**
 * Classify the boundary introduced by entering/leaving an element relative to surrounding text.
 * Returns undefined when the element is a transparent pass-through that does not introduce a boundary.
 */
export function classifyElementBoundary(element: Element): SnapshotBoundaryKind | undefined {
  if (isForcedBreakElement(element)) {
    return 'forced-break';
  }
  if (isTransparentHostElement(element)) {
    return undefined;
  }
  if (isBlockLikeElement(element)) {
    return 'semantic';
  }
  // Unknown inline hosts (em, strong, a, code, …) are semantic: do not match across them.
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
