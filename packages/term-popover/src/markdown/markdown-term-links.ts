import { translate, type Locale } from '@daoyuan/i18n/core';
import { markdownMessages } from './messages';
import type { PhrasingContent, Root } from 'mdast';
import type { Plugin } from 'unified';
import { SKIP, visit } from 'unist-util-visit';
import type { CatalogTermLink } from '@daoyuan/content/terms/domain';
import {
  type ResolvedTermMatcher,
  type TermResolutionCandidate,
} from '@daoyuan/content/terms/domain';
import type { TemplateInlineBranch } from '@daoyuan/content/template-markdown';
import { linkResolvedTerms } from '@daoyuan/content/terms/markdown-text';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { findSearchHighlightRanges } from '@daoyuan/search/query';

export const SHARE_HIGHLIGHT_PROTOCOL = 'share-highlight://';
export const TERM_LINK_PROTOCOL = 'term://';

/** Whether a link was made by these plugins rather than written by the author. */
export function isGeneratedLinkUrl(url: string): boolean {
  return url.startsWith(TERM_LINK_PROTOCOL) || url.startsWith(SHARE_HIGHLIGHT_PROTOCOL);
}

export type MarkdownTermLink = CatalogTermLink;
export type MarkdownTermCandidate = TermResolutionCandidate & {
  link: MarkdownTermLink;
  badgeLabel: string;
};

export type BuildMarkdownTermMatcherInput = {
  locale?: Locale;
  characterLinks?: readonly MarkdownTermLink[];
  loreLinks?: readonly MarkdownTermLink[];
  excludeCharacterTerms: ReadonlySet<string>;
  excludeLoreTerms: ReadonlySet<string>;
};

export function buildMarkdownTermCandidates(input: BuildMarkdownTermMatcherInput): MarkdownTermCandidate[] {
  return [
    ...linkCandidates('character', input.characterLinks, input.excludeCharacterTerms, input.locale ?? 'en'),
    ...linkCandidates('lore', input.loreLinks, input.excludeLoreTerms, input.locale ?? 'en'),
  ];
}

export function remarkResolvedTermLinks(matcher: ResolvedTermMatcher<MarkdownTermCandidate>): Plugin<[], Root, Root> {
  return () => (tree: Root) => {
    linkResolvedTerms(tree, (text) => matcher.findMatches(text), (match) => (
      `${TERM_LINK_PROTOCOL}${encodeURIComponent(match.primary.id)}?term=${encodeURIComponent(match.text)}`
    ));
  };
}

function linkCandidates(
  kind: WikiEntryKind,
  links: readonly MarkdownTermLink[] = [],
  excludeTerms: ReadonlySet<string>,
  locale: Locale,
): MarkdownTermCandidate[] {
  return links.flatMap((link): MarkdownTermCandidate[] => {
    const { target } = link;
    const lore = kind === 'lore' && target?.kind === 'lore' ? target.entry : undefined;
    const title = lore?.title
      ?? (kind === 'character' && target?.kind === 'character' ? target.name : firstTerm(link.terms));
    const terms = link.terms.map((term) => term.trim()).filter((term) => term && !excludeTerms.has(term));
    if (!title || terms.length === 0) return [];

    return [{
      // A link names its entry by its page: one href per entry, whatever source publishes it.
      id: `${kind}:${encodeURIComponent(link.href || title)}`,
      kind,
      title,
      terms,
      href: link.href,
      category: lore?.category,
      link,
      badgeLabel: lore?.category
        ? translate(markdownMessages, locale, 'loreCategory', { category: lore.category })
        : translate(markdownMessages, locale, kind),
    }];
  });
}

function firstTerm(terms: readonly string[]): string {
  return terms.find((term) => term.trim())?.trim() ?? '';
}

function stripShareFragmentMarkdown(text: string): string {
  return text
    .replace(/^#{1,6}\s+/, '')
    .replace(/^>\s*/, '')
    .replace(/^(?:[-*+]|\d+[.)])\s+/, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .trim();
}

type ShareHighlightCandidateGroups = string[][];

function uniqueSortedCandidates(candidates: string[]): string[] {
  return [...new Set(candidates)].sort((a, b) => b.length - a.length);
}

export function normalizeShareHighlightCandidates(fragment: string | undefined): ShareHighlightCandidateGroups {
  if (!fragment) return [];
  const exactCandidates: string[] = [];
  const fallbackCandidates: string[] = [];
  const lines = fragment
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => stripShareFragmentMarkdown(line.trim()))
    .filter((line) => Array.from(line).length >= 2);

  for (const line of lines) {
    exactCandidates.push(line);

    const colonIndex = Math.max(line.lastIndexOf('：'), line.lastIndexOf(':'));
    if (colonIndex === -1) continue;

    const suffix = line.slice(colonIndex + 1).trim();
    if (Array.from(suffix).length >= 2) {
      fallbackCandidates.push(suffix);
    }
  }

  return [uniqueSortedCandidates(exactCandidates), uniqueSortedCandidates(fallbackCandidates)].filter((group) => group.length > 0);
}

type HighlightParent = {
  type: string;
  children: PhrasingContent[];
};

type MarkdownHighlightRange = {
  start: number;
  end: number;
};

type SearchHighlightNode = PhrasingContent & {
  data?: {
    hName?: string;
    hProperties?: Record<string, unknown>;
  };
};

const SHARE_HIGHLIGHT_PARENT_TYPES = new Set(['paragraph', 'heading', 'strong', 'emphasis', 'delete']);
const SEARCH_HIGHLIGHT_ROOT_TYPES = new Set(['paragraph', 'heading']);

function isHighlightParent(node: unknown, types: ReadonlySet<string>): node is HighlightParent {
  if (!node || typeof node !== 'object') return false;
  const candidate = node as { type?: unknown; children?: unknown };
  return typeof candidate.type === 'string' && types.has(candidate.type) && Array.isArray(candidate.children);
}

/** A node of its own: later plugins write to each piece's data. */
function copyNode<Node extends PhrasingContent>(node: Node): Node {
  return node.data ? { ...node, data: structuredClone(node.data) } : { ...node };
}

function clonePhrasingNode(node: PhrasingContent): PhrasingContent {
  if ('children' in node && Array.isArray(node.children)) {
    return {
      ...copyNode(node),
      children: node.children.map((child) => clonePhrasingNode(child as PhrasingContent)),
    } as PhrasingContent;
  }
  return copyNode(node);
}

function phrasingText(node: PhrasingContent): string {
  if (node.type === 'text' || node.type === 'inlineCode') return node.value;
  if (node.type === 'templateInlineTag') return node.text;
  if (node.type === 'break') return '\n';
  if ('children' in node && Array.isArray(node.children)) {
    return node.children.map((child) => phrasingText(child as PhrasingContent)).join('');
  }
  return '';
}

/** Text lengths of the phrasing containers one highlight pass slices, computed once each. */
type PhrasingLengths = Map<PhrasingContent, number>;

function phrasingLength(node: PhrasingContent, lengths: PhrasingLengths): number {
  if (node.type === 'text' || node.type === 'inlineCode') return node.value.length;
  if (node.type === 'templateInlineTag') return node.text.length;
  if (node.type === 'break') return 1;
  if ('children' in node && Array.isArray(node.children)) {
    let length = lengths.get(node);
    if (length === undefined) {
      length = 0;
      for (const child of node.children as PhrasingContent[]) length += phrasingLength(child, lengths);
      lengths.set(node, length);
    }
    return length;
  }
  return 0;
}

/**
 * Which zero-length nodes (images, HTML, empty containers) at a range's edges
 * the range takes. The text around highlights is `closed` and the highlights
 * are `open`, so a node at a highlight's edge stays outside it and every such
 * node lands in exactly one range.
 */
type RangeEdges = 'closed' | 'open';

function rangeOwnsOffset(offset: number, start: number, end: number, edges: RangeEdges): boolean {
  return edges === 'closed'
    ? start <= offset && offset <= end
    : start < offset && offset < end;
}

/** A container with only some of its content. A condition's label and tags stay with the pieces that hold its ends. */
function containerPiece(node: PhrasingContent, children: PhrasingContent[], startsInside: boolean, endsInside: boolean): PhrasingContent {
  const piece = { ...copyNode(node), children } as PhrasingContent | TemplateInlineBranch;
  if (piece.type === 'templateInlineBranch' && startsInside) {
    piece.tag = '';
    piece.data.hProperties = {};
  }
  if (piece.type === 'templateInlineCondition' && endsInside) piece.end = '';
  return piece as PhrasingContent;
}

/** The part of `node`, which starts at `nodeStart`, inside `[start, end]`; offsets are the segment's. */
function slicePhrasingNode(
  node: PhrasingContent,
  nodeStart: number,
  start: number,
  end: number,
  edges: RangeEdges,
  lengths: PhrasingLengths,
): PhrasingContent | null {
  const nodeEnd = nodeStart + phrasingLength(node, lengths);
  if (nodeStart === nodeEnd) {
    return rangeOwnsOffset(nodeStart, start, end, edges) ? clonePhrasingNode(node) : null;
  }

  const from = Math.max(start, nodeStart) - nodeStart;
  const to = Math.min(end, nodeEnd) - nodeStart;

  if ('children' in node && Array.isArray(node.children)) {
    // A container touching the range at one offset may still hold zero-length nodes there.
    if (from > to) return null;
    const children: PhrasingContent[] = [];
    appendPhrasingRange(children, node.children as PhrasingContent[], nodeStart, start, end, edges, lengths);
    if (children.length === 0) return null;
    return containerPiece(node, children, from > 0, to < nodeEnd - nodeStart);
  }

  if (from >= to) return null;

  // A tag is one mark, whole in the range that reaches it first.
  if (node.type === 'templateInlineTag') return from === 0 ? copyNode(node) : null;

  if (node.type === 'text') {
    return { ...node, value: node.value.slice(from, to) };
  }

  if (node.type === 'inlineCode') {
    if (from === 0 && to === node.value.length) return clonePhrasingNode(node);
    return { type: 'text', value: node.value.slice(from, to) };
  }

  if (node.type === 'break') {
    return from === 0 && to >= 1 ? clonePhrasingNode(node) : null;
  }

  return null;
}

/** Appends the parts of `children`, the first starting at `childrenStart`, inside `[start, end]`. */
function appendPhrasingRange(
  output: PhrasingContent[],
  children: PhrasingContent[],
  childrenStart: number,
  start: number,
  end: number,
  edges: RangeEdges,
  lengths: PhrasingLengths,
) {
  let cursor = childrenStart;

  for (const child of children) {
    const childStart = cursor;
    if (childStart > end) break;
    cursor = childStart + phrasingLength(child, lengths);
    const sliced = slicePhrasingNode(child, childStart, start, end, edges, lengths);
    if (sliced) output.push(sliced);
  }
}

function hasDirectLinkChild(children: PhrasingContent[]): boolean {
  return children.some((child) => child.type === 'link');
}

function findCandidateMatches(text: string, candidates: string[]): MarkdownHighlightRange[] {
  const matches: MarkdownHighlightRange[] = [];
  let cursor = 0;

  while (cursor < text.length) {
    let matchedCandidate = '';
    let matchedIndex = -1;

    for (const candidate of candidates) {
      const nextIndex = text.indexOf(candidate, cursor);
      if (nextIndex !== -1 && (matchedIndex === -1 || nextIndex < matchedIndex || (nextIndex === matchedIndex && candidate.length > matchedCandidate.length))) {
        matchedCandidate = candidate;
        matchedIndex = nextIndex;
      }
    }

    if (matchedIndex === -1) break;

    matches.push({
      start: matchedIndex,
      end: matchedIndex + matchedCandidate.length,
    });
    cursor = matchedIndex + matchedCandidate.length;
  }

  return matches;
}

/** `children` with each matched range of their `text` in its own node. */
function wrapHighlightRanges(
  children: PhrasingContent[],
  text: string,
  matches: readonly MarkdownHighlightRange[],
  createNode: (children: PhrasingContent[]) => PhrasingContent,
): PhrasingContent[] {
  const parts: PhrasingContent[] = [];
  const lengths: PhrasingLengths = new Map();
  let rangeStart = 0;

  for (const { start, end } of matches) {
    appendPhrasingRange(parts, children, 0, rangeStart, start, 'closed', lengths);
    const highlighted: PhrasingContent[] = [];
    appendPhrasingRange(highlighted, children, 0, start, end, 'open', lengths);
    if (highlighted.length > 0) parts.push(createNode(highlighted));
    rangeStart = end;
  }

  appendPhrasingRange(parts, children, 0, rangeStart, text.length, 'closed', lengths);
  return parts;
}

function createSearchHighlightNode(children: PhrasingContent[]): PhrasingContent {
  return {
    type: 'emphasis',
    data: {
      hName: 'mark',
      hProperties: {
        className: ['c-catalog-highlight', 'c-search-highlight'],
      },
    },
    children,
  } as SearchHighlightNode;
}

function highlightSearchSegment(
  children: PhrasingContent[],
  searchQuery: string,
): PhrasingContent[] {
  const text = children.map(phrasingText).join('');
  const matches = findSearchHighlightRanges(text, searchQuery);
  if (matches.length === 0) return children;

  return wrapHighlightRanges(children, text, matches, createSearchHighlightNode);
}

function hasLinkDescendant(node: PhrasingContent): boolean {
  if (node.type === 'link') return true;
  if (!('children' in node) || !Array.isArray(node.children)) return false;
  return node.children.some((child) => hasLinkDescendant(child as PhrasingContent));
}

function highlightSearchNode(node: PhrasingContent, searchQuery: string): PhrasingContent {
  if (node.type === 'link' && node.url.startsWith(SHARE_HIGHLIGHT_PROTOCOL)) {
    return node;
  }
  if (!('children' in node) || !Array.isArray(node.children)) {
    return node;
  }

  return {
    ...node,
    children: highlightSearchChildren(node.children as PhrasingContent[], searchQuery),
  } as PhrasingContent;
}

function highlightSearchChildren(
  children: PhrasingContent[],
  searchQuery: string,
): PhrasingContent[] {
  const output: PhrasingContent[] = [];
  let segment: PhrasingContent[] = [];

  const appendSegment = () => {
    output.push(...highlightSearchSegment(segment, searchQuery));
    segment = [];
  };

  for (const child of children) {
    if (!hasLinkDescendant(child)) {
      segment.push(child);
      continue;
    }

    appendSegment();
    output.push(highlightSearchNode(child, searchQuery));
  }

  appendSegment();
  return output;
}

export function remarkShareHighlight(
  shareCandidateGroups: ShareHighlightCandidateGroups,
): Plugin<[], Root, Root> {
  return () => (tree: Root) => {
    let insertedCommentButton = false;
    let selectedShareCandidates: string[] = [];

    for (const candidates of shareCandidateGroups) {
      let hasMatch = false;

      visit(tree, (node) => {
        if (hasMatch) return SKIP;
        if (node.type === 'link' || node.type === 'linkReference') return SKIP;
        if (!isHighlightParent(node, SHARE_HIGHLIGHT_PARENT_TYPES) || hasDirectLinkChild(node.children)) return;
        const text = node.children.map(phrasingText).join('');
        if (!candidates.some((candidate) => text.includes(candidate))) return;
        hasMatch = true;
        return SKIP;
      });

      if (hasMatch) {
        selectedShareCandidates = candidates;
        break;
      }
    }

    if (selectedShareCandidates.length === 0) return;

    visit(tree, (node) => {
      if (node.type === 'link' || node.type === 'linkReference') return SKIP;
      if (!isHighlightParent(node, SHARE_HIGHLIGHT_PARENT_TYPES) || hasDirectLinkChild(node.children)) return;

      const text = node.children.map(phrasingText).join('');
      const matches = findCandidateMatches(text, selectedShareCandidates);

      if (matches.length === 0) return;

      node.children = wrapHighlightRanges(node.children, text, matches, (children) => {
        const url = `${SHARE_HIGHLIGHT_PROTOCOL}${insertedCommentButton ? 'text' : 'comment'}`;
        insertedCommentButton = true;
        return { type: 'link', url, children } as PhrasingContent;
      });
      return SKIP;
    });
  };
}

export function remarkSearchHighlights(searchQuery: string): Plugin<[], Root, Root> {
  return () => (tree: Root) => {
    if (!searchQuery.trim()) return;

    visit(tree, (node) => {
      if (!isHighlightParent(node, SEARCH_HIGHLIGHT_ROOT_TYPES)) return;
      node.children = highlightSearchChildren(node.children, searchQuery);
      return SKIP;
    });
  };
}

/** A selection's lines without their margins and blank lines; Sharing bounds its length. */
export function normalizeSelectedFragment(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n');
}
