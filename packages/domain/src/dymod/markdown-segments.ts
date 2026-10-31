import type { Root } from 'mdast';

/**
 * micromark keeps every parse event of a document alive until the whole AST is
 * compiled, which costs far more heap than the source: one 2.75 MB entry needs
 * over 256 MiB. Long documents are therefore parsed in bounded segments, split
 * only where the result is provably what a whole-document parse would produce.
 * Compiler profiles freeze parser output, so this must never change it.
 */
export const MARKDOWN_SEGMENT_TARGET_LENGTH = 32_768;

const SENTINEL = 'workshopmarkdownsegmentsentinel';

export type MarkdownSegmentBoundary = Readonly<{
  offset: number;
  /** Zero-based line of the first character after the boundary. */
  line: number;
  /** A block boundary falls between blocks; a line boundary inside a paragraph. */
  kind: 'block' | 'line';
}>;

export type ParsedMarkdownSegment = Readonly<{
  tree: Root;
  lineOffset: number;
  /** What separates this segment's serialized form from the previous one. */
  separator: '' | '\n';
}>;

const BLANK_LINE = /^[ \t]*$/u;
// After a blank line, any other line at column one closes every open container
// except a list that it continues as a sibling item. A BOM only has meaning at
// the start of a parse.
const UNSAFE_BLOCK_START = /^(?:[ \t﻿]|[-+*]|\d{1,9}[.)])/u;
const CLOSED_LINK = /!?\[[^[\]\\`*_~<>&|\n]*\]\([^\s()<>\\`*_~&|[\]]*\)/gu;
// A line without these has only same-line inline syntax: no construct can open
// on it and close on another, and no block can start on it or interrupt it.
const INERT_LINE_FORBIDDEN = /[*_~`<>&\\|[\]]|[ \t]$/u;
const INERT_LINE_UNSAFE_START = /^(?:[\s﻿#=:+-]|\d{1,9}[.)])/u;

function isInertLine(line: string): boolean {
  return !INERT_LINE_UNSAFE_START.test(line)
    && !INERT_LINE_FORBIDDEN.test(line.replace(CLOSED_LINK, ''));
}

/**
 * Lists candidate split points at least a target length apart. Everything else
 * needed to trust a candidate is proved per segment by the parse below.
 */
export function markdownSegmentBoundaries(
  source: string,
): readonly MarkdownSegmentBoundary[] {
  // Definitions apply across the document and change how other text parses, and
  // CR handling depends on the following character.
  if (
    source.length <= MARKDOWN_SEGMENT_TARGET_LENGTH
    || source.includes(']:')
    || source.includes('\r')
  ) {
    return [];
  }

  const boundaries: MarkdownSegmentBoundary[] = [];
  let lastBoundaryOffset = 0;
  let lineNumber = 0;
  let lineStart = 0;
  let previousBlank = false;
  // Boundaries inside the current run of non-blank lines wait until the whole
  // run is known to be inert; a single other line disqualifies all of them.
  let runBoundaries: MarkdownSegmentBoundary[] = [];
  let runInert = true;
  const flushRun = () => {
    if (runInert) boundaries.push(...runBoundaries);
    if (boundaries.length > 0) {
      lastBoundaryOffset = boundaries[boundaries.length - 1]!.offset;
    }
    runBoundaries = [];
    runInert = true;
  };

  while (lineStart < source.length) {
    const newline = source.indexOf('\n', lineStart);
    const lineEnd = newline === -1 ? source.length : newline;
    const line = source.slice(lineStart, lineEnd);
    if (BLANK_LINE.test(line)) {
      flushRun();
      previousBlank = true;
    } else {
      if (
        previousBlank
        && lineStart - lastBoundaryOffset >= MARKDOWN_SEGMENT_TARGET_LENGTH
        && !UNSAFE_BLOCK_START.test(line)
      ) {
        boundaries.push(Object.freeze({
          offset: lineStart,
          line: lineNumber,
          kind: 'block',
        }));
        lastBoundaryOffset = lineStart;
      } else if (
        !previousBlank
        && runInert
        && lineStart - (runBoundaries.at(-1)?.offset ?? lastBoundaryOffset)
          >= MARKDOWN_SEGMENT_TARGET_LENGTH
      ) {
        runBoundaries.push(Object.freeze({
          offset: lineStart,
          line: lineNumber,
          kind: 'line',
        }));
      }
      runInert &&= isInertLine(line);
      previousBlank = false;
    }
    lineNumber += 1;
    lineStart = lineEnd + 1;
  }
  flushRun();
  return Object.freeze(boundaries);
}

function isClosedBySentinel(tree: Root): boolean {
  const last = tree.children[tree.children.length - 1];
  const only = last?.type === 'paragraph' && last.children.length === 1
    ? last.children[0]
    : undefined;
  return only?.type === 'text' && only.value === SENTINEL;
}

/**
 * Parses a source one bounded segment at a time, releasing each AST before the
 * next. A trailing paragraph proves every construct in a segment closed: one
 * that runs on past a blank line, such as a fence or HTML comment, swallows it.
 * Such a segment is reparsed over twice the span, keeping the total work linear.
 */
export function forEachMarkdownSegment(
  source: string,
  parse: (source: string) => Root,
  visit: (segment: ParsedMarkdownSegment) => void,
): void {
  const boundaries = markdownSegmentBoundaries(source);
  let start: MarkdownSegmentBoundary | undefined;
  let nextIndex = 0;
  while (nextIndex <= boundaries.length) {
    const segmentStart = start;
    let span = 1;
    let tree: Root | undefined;
    while (tree === undefined) {
      const end = boundaries[nextIndex + span - 1];
      const slice = source.slice(segmentStart?.offset ?? 0, end?.offset);
      if (end === undefined) {
        tree = parse(slice);
        nextIndex = boundaries.length + 1;
        break;
      }
      const candidate = parse(`${slice}\n\n${SENTINEL}`);
      if (isClosedBySentinel(candidate)) {
        candidate.children.pop();
        tree = candidate;
        start = end;
        nextIndex += span;
      } else {
        span = Math.min(span * 2, boundaries.length - nextIndex + 1);
      }
    }
    visit(Object.freeze({
      tree,
      lineOffset: segmentStart?.line ?? 0,
      separator: segmentStart?.kind === 'block' ? '\n' : '',
    }));
  }
}
