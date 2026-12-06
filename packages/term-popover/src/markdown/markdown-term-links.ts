import { translate, type Locale } from '@daoyuan/i18n/core';
import { markdownMessages } from './messages';
import type { PhrasingContent, Root, Text } from 'mdast';
import type { Plugin } from 'unified';
import { SKIP, visit } from 'unist-util-visit';
import type { CatalogTermLink } from '@daoyuan/content/terms/domain';
import {
  type ResolvedTermMatcher,
  type TermResolutionCandidate,
} from '@daoyuan/content/terms/domain';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { findSearchHighlightRanges } from '@daoyuan/search/query';

export const CHARACTER_LINK_PROTOCOL = 'character://';
export const LORE_LINK_PROTOCOL = 'lore://';
export const SHARE_HIGHLIGHT_PROTOCOL = 'share-highlight://';
export const TERM_LINK_PROTOCOL = 'term://';

export type MarkdownTermLink = CatalogTermLink;
export type MarkdownTermCandidate = TermResolutionCandidate & {
  linkKind: WikiEntryKind;
  link: MarkdownTermLink;
  badgeLabel: string;
};

export type BuildMarkdownTermMatcherInput = {
  characterNames: readonly string[];
  locale?: Locale;
  characterLinks?: readonly MarkdownTermLink[];
  loreLinks?: readonly MarkdownTermLink[];
  excludeCharacterTerms: ReadonlySet<string>;
  excludeLoreTerms: ReadonlySet<string>;
};

export function buildMarkdownTermCandidates(input: BuildMarkdownTermMatcherInput): MarkdownTermCandidate[] {
  return [
    ...characterCandidates(input.characterLinks, input.characterNames, input.excludeCharacterTerms, input.locale ?? 'en'),
    ...loreCandidates(input.loreLinks, input.excludeLoreTerms, input.locale ?? 'en'),
  ];
}

export function remarkResolvedTermLinks(matcher: ResolvedTermMatcher<MarkdownTermCandidate>): Plugin<[], Root, Root> {
  return () => (tree: Root) => {
    visit(tree, (node, index, parent) => {
      // Text anywhere inside an author's link keeps that link: no nested term links.
      if (node.type === 'link' || node.type === 'linkReference') return SKIP;
      if (node.type !== 'text' || !parent || index == null) return;
      const matches = matcher.findMatches(node.value);
      if (matches.length === 0) return;

      const parts: PhrasingContent[] = [];
      let lastIndex = 0;

      for (const match of matches) {
        if (match.start > lastIndex) {
          parts.push({ type: 'text', value: node.value.slice(lastIndex, match.start) });
        }
        parts.push({
          type: 'link',
          url: `${TERM_LINK_PROTOCOL}${encodeURIComponent(match.primary.id)}?term=${encodeURIComponent(match.text)}`,
          children: [{ type: 'text', value: match.text }],
        });
        lastIndex = match.end;
      }

      if (lastIndex < node.value.length) {
        parts.push({ type: 'text', value: node.value.slice(lastIndex) });
      }

      parent.children.splice(index, 1, ...parts);
      return [SKIP, index + parts.length];
    });
  };
}

function characterCandidates(
  characterLinks: readonly MarkdownTermLink[] | undefined,
  characterNames: readonly string[],
  excludeTerms: ReadonlySet<string>,
  locale: Locale,
): MarkdownTermCandidate[] {
  const candidates: MarkdownTermCandidate[] = [];

  for (const link of characterLinks ?? []) {
    const title = link.target?.kind === 'character' ? link.target.name : firstTerm(link.terms);
    const terms = link.terms.map((term) => term.trim()).filter((term) => term && !excludeTerms.has(term));
    if (!title || terms.length === 0) continue;

    candidates.push({
      id: characterCandidateId(link, title),
      kind: 'character',
      linkKind: 'character',
      title,
      terms,
      href: link.href,
      priority: 10,
      link,
      badgeLabel: translate(markdownMessages, locale, 'character'),
    });
  }

  if (candidates.length > 0) {
    return candidates;
  }

  for (const name of characterNames) {
    const cleaned = name.trim();
    if (!cleaned || excludeTerms.has(cleaned)) continue;

    candidates.push({
      id: `character:${encodeURIComponent(cleaned)}`,
      kind: 'character',
      linkKind: 'character',
      title: cleaned,
      terms: [cleaned],
      href: '',
      priority: 10,
      link: { terms: [cleaned], href: '' },
      badgeLabel: translate(markdownMessages, locale, 'character'),
    });
  }

  return candidates;
}

function loreCandidates(
  loreLinks: readonly MarkdownTermLink[] | undefined,
  excludeTerms: ReadonlySet<string>,
  locale: Locale,
): MarkdownTermCandidate[] {
  const candidates: MarkdownTermCandidate[] = [];

  for (const link of loreLinks ?? []) {
    const title = link.target?.kind === 'lore' ? link.target.entry.title : firstTerm(link.terms);
    const category = link.target?.kind === 'lore' ? link.target.entry.category : undefined;
    const terms = link.terms.map((term) => term.trim()).filter((term) => term && !excludeTerms.has(term));
    if (!title || terms.length === 0) continue;

    candidates.push({
      id: loreCandidateId(link, title),
      kind: 'lore',
      linkKind: 'lore',
      title,
      terms,
      href: link.href,
      category,
      priority: 20,
      link,
      badgeLabel: category
        ? translate(markdownMessages, locale, 'loreCategory', { category })
        : translate(markdownMessages, locale, 'lore'),
    });
  }

  return candidates;
}

function firstTerm(terms: readonly string[]): string {
  return terms.find((term) => term.trim())?.trim() ?? '';
}

/** A link names its entry by its page: one href per entry, whatever source publishes it. */
function characterCandidateId(link: MarkdownTermLink, fallbackTitle: string): string {
  return `character:${encodeURIComponent(link.href || fallbackTitle)}`;
}

function loreCandidateId(link: MarkdownTermLink, fallbackTitle: string): string {
  return `lore:${encodeURIComponent(link.href || fallbackTitle)}`;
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

type ShareHighlightParent = {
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

function isShareHighlightParent(node: unknown): node is ShareHighlightParent {
  if (!node || typeof node !== 'object') return false;
  const candidate = node as { type?: unknown; children?: unknown };
  return typeof candidate.type === 'string' && SHARE_HIGHLIGHT_PARENT_TYPES.has(candidate.type) && Array.isArray(candidate.children);
}

function isSearchHighlightRoot(node: unknown): node is ShareHighlightParent {
  if (!node || typeof node !== 'object') return false;
  const candidate = node as { type?: unknown; children?: unknown };
  return typeof candidate.type === 'string' && SEARCH_HIGHLIGHT_ROOT_TYPES.has(candidate.type) && Array.isArray(candidate.children);
}

function clonePhrasingNode(node: PhrasingContent): PhrasingContent {
  if ('children' in node && Array.isArray(node.children)) {
    return {
      ...node,
      children: node.children.map((child) => clonePhrasingNode(child as PhrasingContent)),
    } as PhrasingContent;
  }
  return { ...node };
}

function phrasingText(node: PhrasingContent): string {
  if (node.type === 'text' || node.type === 'inlineCode') return node.value;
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
    return { ...node, children } as PhrasingContent;
  }

  if (from >= to) return null;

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

  const parts: PhrasingContent[] = [];
  const lengths: PhrasingLengths = new Map();
  let rangeStart = 0;

  for (const match of matches) {
    appendPhrasingRange(parts, children, 0, rangeStart, match.start, 'closed', lengths);
    const highlightedChildren: PhrasingContent[] = [];
    appendPhrasingRange(highlightedChildren, children, 0, match.start, match.end, 'open', lengths);
    parts.push(createSearchHighlightNode(
      highlightedChildren.length > 0
        ? highlightedChildren
        : [{ type: 'text', value: text.slice(match.start, match.end) } satisfies Text],
    ));
    rangeStart = match.end;
  }

  appendPhrasingRange(parts, children, 0, rangeStart, text.length, 'closed', lengths);
  return parts;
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
        if (!isShareHighlightParent(node) || hasDirectLinkChild(node.children)) return;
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
      if (!isShareHighlightParent(node) || hasDirectLinkChild(node.children)) return;

      const text = node.children.map(phrasingText).join('');
      const matches = findCandidateMatches(text, selectedShareCandidates);

      if (matches.length === 0) return;

      const parts: PhrasingContent[] = [];
      const lengths: PhrasingLengths = new Map();
      let rangeStart = 0;

      for (const match of matches) {
        appendPhrasingRange(parts, node.children, 0, rangeStart, match.start, 'closed', lengths);
        const highlightedChildren: PhrasingContent[] = [];
        appendPhrasingRange(highlightedChildren, node.children, 0, match.start, match.end, 'open', lengths);
        const children = highlightedChildren.length > 0
          ? highlightedChildren
          : [{ type: 'text', value: text.slice(match.start, match.end) } satisfies Text];
        parts.push({
          type: 'link',
          url: insertedCommentButton
            ? `${SHARE_HIGHLIGHT_PROTOCOL}text`
            : `${SHARE_HIGHLIGHT_PROTOCOL}comment`,
          children,
        });
        insertedCommentButton = true;
        rangeStart = match.end;
      }

      appendPhrasingRange(parts, node.children, 0, rangeStart, text.length, 'closed', lengths);
      node.children = parts;
      return SKIP;
    });
  };
}

export function remarkSearchHighlights(searchQuery: string): Plugin<[], Root, Root> {
  return () => (tree: Root) => {
    if (!searchQuery.trim()) return;

    visit(tree, (node) => {
      if (!isSearchHighlightRoot(node)) return;
      node.children = highlightSearchChildren(node.children, searchQuery);
      return SKIP;
    });
  };
}

const SELECTED_FRAGMENT_MAX_LENGTH = 800;

export function normalizeSelectedFragment(text: string): string {
  const normalized = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return normalized.slice(0, codeUnitCutKeepingPairs(normalized, SELECTED_FRAGMENT_MAX_LENGTH)).trim();
}

/** Where to cut `text` to at most `maxLength` code units without splitting a surrogate pair. */
function codeUnitCutKeepingPairs(text: string, maxLength: number): number {
  if (text.length <= maxLength) return text.length;
  const last = text.charCodeAt(maxLength - 1);
  const next = text.charCodeAt(maxLength);
  const splitsPair = last >= 0xd800 && last <= 0xdbff && next >= 0xdc00 && next <= 0xdfff;
  return splitsPair ? maxLength - 1 : maxLength;
}

export function linkMapFromTerms(links: readonly MarkdownTermLink[] | undefined): Map<string, MarkdownTermLink> {
  const map = new Map<string, MarkdownTermLink>();
  for (const link of links ?? []) {
    for (const term of link.terms) {
      if (term && !map.has(term)) {
        map.set(term, link);
      }
    }
  }
  return map;
}
