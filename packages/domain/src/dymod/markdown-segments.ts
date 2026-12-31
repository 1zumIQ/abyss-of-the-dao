import type { Nodes, Root } from 'mdast';
import { definitions } from 'mdast-util-definitions';
import { visit } from 'unist-util-visit';
import remarkGfm from 'remark-gfm';
import remarkParse from 'remark-parse';
import { unified } from 'unified';

export function unwrapRemarkPlugin<Value>(plugin: Value): Value {
  if (typeof plugin === 'object' && plugin !== null && 'default' in plugin) {
    return (plugin as { readonly default: Value }).default;
  }
  return plugin;
}

/** README previews and resource inspection use the same Markdown grammar. */
export const workshopMarkdownParser = unified()
  .use(unwrapRemarkPlugin(remarkParse))
  .use(unwrapRemarkPlugin(remarkGfm))
  .freeze();

/** Resolve literal and reference destinations on the tree the caller actually parsed. */
export function visitMarkdownResources(
  tree: Root,
  reference: (node: Nodes, kind: 'link' | 'image', destination: string) => void,
  html?: (node: Nodes) => void,
): void {
  let resolve: ReturnType<typeof definitions> | undefined;
  visit(tree, (node: Nodes) => {
    if (node.type === 'link' || node.type === 'image') {
      reference(node, node.type, node.url);
    } else if (node.type === 'linkReference' || node.type === 'imageReference') {
      const definition = (resolve ??= definitions(tree))(node.identifier);
      if (definition) reference(node, node.type === 'linkReference' ? 'link' : 'image', definition.url);
    } else if (node.type === 'html') {
      html?.(node);
    }
  });
}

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
  offset: number;
  lineOffset: number;
  /** What separates this segment's serialized form from the previous one. */
  separator: '' | '\n';
}>;

const BLANK_LINE = /^[ \t]*$/u;
// After a blank line, any other line at column one closes every open container
// except a list that it continues as a sibling item. A BOM only has meaning at
// the start of a parse.
const UNSAFE_BLOCK_START = /^(?:[ \t\uFEFF]|[-+*]|\d{1,9}[.)])/u;
// Each pattern matches a span that pairs within its own line whatever surrounds
// it. Applied in binding order: code spans first, then emphasis, then brackets.
const CLOSED_CODE_SPAN = /(?<!`)(`{1,2})(?!`)[^`\n]+(?<!`)\1(?!`)/gu;
// Equal runs of one or two pair with each other. The opener must be able to open
// and the closer to close wherever they sit, so an earlier or later unmatched
// delimiter cannot take either one; all such delimiters make a line non-inert.
const CLOSED_EMPHASIS = /(?<!\*)(?:(?<=^|[ \t])|(?=\*{1,2}[\p{L}\p{N}]))(\*{1,2})(?![\s*])[^*\n[\]\\`<>&|_~]*(?:(?<=[\p{L}\p{N}])|(?<=\S)(?=\*{1,2}(?:[ \t]|$)))\1(?!\*)/gu;
const CLOSED_LINK = /!?\[[^[\]\\`*_~<>&|\n]*\]\([^\s()<>\\`*_~&|[\]]*\)/gu;
// A `(` could begin a destination that continues on the next line, and a `:` a
// definition when a split makes this the first line of a paragraph.
const CLOSED_BRACKETS = /\[[^[\]\\`*_~<>&|\n]*\](?![(:])/gu;
// A line without these has only same-line inline syntax: no construct can open
// on it and close on another, and no block can start on it or interrupt it.
const INERT_LINE_FORBIDDEN = /[*_~`<>&\\|[\]]/u;
const INERT_LINE_UNSAFE_EDGE = /^(?:[\s\uFEFF#=:+-]|\d{1,9}[.)])|[ \t]$/u;

function isInertLine(line: string): boolean {
  if (INERT_LINE_UNSAFE_EDGE.test(line)) return false;
  const rest = line
    .replace(CLOSED_CODE_SPAN, '')
    .replace(CLOSED_EMPHASIS, '')
    .replace(CLOSED_LINK, '')
    .replace(CLOSED_BRACKETS, '');
  return !INERT_LINE_FORBIDDEN.test(rest);
}

const BRACKET_LABEL = /\[([^[\]\\\n]*)\](:?)/gu;

function normalizedLabel(label: string): string {
  return label.replace(/\s+/gu, ' ').trim().toLowerCase().toUpperCase();
}

/**
 * Definitions apply across the document, but only matter to text that can name
 * them. Splitting is safe when every `[label]:` is unique and no other bracket
 * pair uses its label, as nothing in another segment can then resolve to it.
 */
function definitionsCanBeSplit(source: string): boolean {
  if (!source.includes(']:')) return true;
  const defined = new Set<string>();
  const used = new Set<string>();
  const rest = source.replace(BRACKET_LABEL, (_match, label: string, colon: string) => {
    const normalized = normalizedLabel(label);
    if (colon === '') {
      used.add(normalized);
    } else if (defined.has(normalized)) {
      used.add(normalized);
    } else {
      defined.add(normalized);
    }
    return '';
  });
  return !rest.includes(']') && ![...defined].some((label) => used.has(label));
}

/**
 * Lists candidate split points at least a target length apart. Everything else
 * needed to trust a candidate is proved per segment by the parse below.
 */
export function markdownSegmentBoundaries(
  source: string,
): readonly MarkdownSegmentBoundary[] {
  // CR handling depends on the following character.
  if (
    source.length <= MARKDOWN_SEGMENT_TARGET_LENGTH
    || source.includes('\r')
    || !definitionsCanBeSplit(source)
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
      offset: segmentStart?.offset ?? 0,
      lineOffset: segmentStart?.line ?? 0,
      separator: segmentStart?.kind === 'block' ? '\n' : '',
    }));
  }
}
