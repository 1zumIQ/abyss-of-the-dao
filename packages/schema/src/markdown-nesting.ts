/** Markdown elements nested deeper than this can exhaust the stack that walks or draws them. */
export const MAX_MARKDOWN_NESTING = 100;

const LINE_MARKER = String.raw`[\t ]*(?:>|[-*+][\t ]|\d{1,9}[.)][\t ])`;
const EXCESS_MARKERS = new RegExp(`^((?:${LINE_MARKER}){${MAX_MARKDOWN_NESTING}})(?:${LINE_MARKER})+`, 'gm');

/**
 * Drops quote and list markers past the limit at the start of a line, which the parser itself takes seconds to
 * nest. Whoever parses text the shared renderer draws applies this first, so both see the same tree.
 */
export function boundMarkdownMarkers(source: string): string {
  return source.replace(EXCESS_MARKERS, '$1');
}
