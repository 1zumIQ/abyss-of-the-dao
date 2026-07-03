import type { PhrasingContent, Root, Text } from 'mdast';
import type { Plugin } from 'unified';
import { SKIP, visit } from 'unist-util-visit';
import type { ModalTermLink } from '../navigation/modalTermLinks';

export const CHARACTER_LINK_PROTOCOL = 'character://';
export const LORE_LINK_PROTOCOL = 'lore://';
export const SHARE_HIGHLIGHT_PROTOCOL = 'share-highlight://';

export type MarkdownTermLink = ModalTermLink;

export function buildNamePattern(names: string[]): RegExp | null {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return null;
  const sorted = unique.sort((a, b) => b.length - a.length);
  const escaped = sorted.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(${escaped.join('|')})`, 'g');
}

export function remarkTermLinks(namePattern: RegExp, excludeNames: ReadonlySet<string>, protocol: string): Plugin<[], Root, Root> {
  return () => (tree: Root) => {
    visit(tree, 'text', (node: Text, index, parent) => {
      if (!parent || index == null) return;
      if (parent.type === 'link') return;
      const text = node.value;
      namePattern.lastIndex = 0;
      const parts: PhrasingContent[] = [];
      let lastIndex = 0;
      let match: RegExpExecArray | null;

      while ((match = namePattern.exec(text)) !== null) {
        const name = match[1];
        if (excludeNames.has(name)) continue;
        const start = match.index;
        if (start > lastIndex) {
          parts.push({ type: 'text', value: text.slice(lastIndex, start) });
        }
        parts.push({
          type: 'link',
          url: `${protocol}${encodeURIComponent(name)}`,
          children: [{ type: 'text', value: name }],
        });
        lastIndex = start + name.length;
      }

      if (parts.length === 0) return;
      if (lastIndex < text.length) {
        parts.push({ type: 'text', value: text.slice(lastIndex) });
      }
      parent.children.splice(index, 1, ...parts);
      return [SKIP, index + parts.length];
    });
  };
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

type ShareHighlightMatch = {
  start: number;
  end: number;
  href: string;
};

const SHARE_HIGHLIGHT_PARENT_TYPES = new Set(['paragraph', 'heading', 'strong', 'emphasis', 'delete']);

function isShareHighlightParent(node: unknown): node is ShareHighlightParent {
  if (!node || typeof node !== 'object') return false;
  const candidate = node as { type?: unknown; children?: unknown };
  return typeof candidate.type === 'string' && SHARE_HIGHLIGHT_PARENT_TYPES.has(candidate.type) && Array.isArray(candidate.children);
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

function slicePhrasingNode(node: PhrasingContent, start: number, end: number): PhrasingContent | null {
  if (start >= end) return null;

  if (node.type === 'text') {
    return { ...node, value: node.value.slice(start, end) };
  }

  if (node.type === 'inlineCode') {
    if (start === 0 && end === node.value.length) return clonePhrasingNode(node);
    return { type: 'text', value: node.value.slice(start, end) };
  }

  if (node.type === 'break') {
    return start === 0 && end >= 1 ? clonePhrasingNode(node) : null;
  }

  if ('children' in node && Array.isArray(node.children)) {
    const children: PhrasingContent[] = [];
    let cursor = 0;

    for (const child of node.children as PhrasingContent[]) {
      const childText = phrasingText(child);
      const childStart = cursor;
      const childEnd = childStart + childText.length;
      const overlapStart = Math.max(start, childStart);
      const overlapEnd = Math.min(end, childEnd);

      if (overlapStart < overlapEnd) {
        const sliced = slicePhrasingNode(child, overlapStart - childStart, overlapEnd - childStart);
        if (sliced) children.push(sliced);
      }

      cursor = childEnd;
    }

    if (children.length === 0) return null;
    return { ...node, children } as PhrasingContent;
  }

  return null;
}

function appendPhrasingRange(output: PhrasingContent[], children: PhrasingContent[], start: number, end: number) {
  if (start >= end) return;
  let cursor = 0;

  for (const child of children) {
    const childText = phrasingText(child);
    const childStart = cursor;
    const childEnd = childStart + childText.length;
    const overlapStart = Math.max(start, childStart);
    const overlapEnd = Math.min(end, childEnd);

    if (overlapStart < overlapEnd) {
      const sliced = slicePhrasingNode(child, overlapStart - childStart, overlapEnd - childStart);
      if (sliced) output.push(sliced);
    }

    cursor = childEnd;
  }
}

function hasDirectLinkChild(children: PhrasingContent[]): boolean {
  return children.some((child) => child.type === 'link');
}

function findShareHighlightMatches(text: string, candidates: string[], insertedCommentButton: boolean): {
  matches: ShareHighlightMatch[];
  insertedCommentButton: boolean;
} {
  const matches: ShareHighlightMatch[] = [];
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

    const href = insertedCommentButton ? `${SHARE_HIGHLIGHT_PROTOCOL}text` : `${SHARE_HIGHLIGHT_PROTOCOL}comment`;
    matches.push({ start: matchedIndex, end: matchedIndex + matchedCandidate.length, href });
    insertedCommentButton = true;
    cursor = matchedIndex + matchedCandidate.length;
  }

  return { matches, insertedCommentButton };
}

export function remarkShareHighlight(candidateGroups: ShareHighlightCandidateGroups): Plugin<[], Root, Root> {
  return () => (tree: Root) => {
    let insertedCommentButton = false;
    let selectedCandidates: string[] = [];

    for (const candidates of candidateGroups) {
      let hasMatch = false;

      visit(tree, (node) => {
        if (hasMatch) return SKIP;
        if (!isShareHighlightParent(node) || hasDirectLinkChild(node.children)) return;
        const text = node.children.map(phrasingText).join('');
        if (!candidates.some((candidate) => text.includes(candidate))) return;
        hasMatch = true;
        return SKIP;
      });

      if (hasMatch) {
        selectedCandidates = candidates;
        break;
      }
    }

    if (selectedCandidates.length === 0) return;

    visit(tree, (node) => {
      if (!isShareHighlightParent(node) || hasDirectLinkChild(node.children)) return;

      const text = node.children.map(phrasingText).join('');
      const result = findShareHighlightMatches(text, selectedCandidates, insertedCommentButton);
      const { matches } = result;
      insertedCommentButton = result.insertedCommentButton;

      if (matches.length === 0) return;

      const parts: PhrasingContent[] = [];
      let rangeStart = 0;

      for (const match of matches) {
        appendPhrasingRange(parts, node.children, rangeStart, match.start);
        const highlightedChildren: PhrasingContent[] = [];
        appendPhrasingRange(highlightedChildren, node.children, match.start, match.end);
        parts.push({
          type: 'link',
          url: match.href,
          children: highlightedChildren.length > 0 ? highlightedChildren : [{ type: 'text', value: text.slice(match.start, match.end) }],
        });
        rangeStart = match.end;
      }

      appendPhrasingRange(parts, node.children, rangeStart, text.length);
      node.children = parts;
      return SKIP;
    });
  };
}

export function normalizeMarkdown(text: string): string {
  if (!text) return text;

  let normalized = text.replace(/[\u00A0\u3000]/g, ' ');
  const lines = normalized.split('\n');
  let minIndent = Infinity;
  for (const line of lines) {
    if (line.trim().length === 0) continue;
    const match = line.match(/^([ \t]*)/);
    if (match) {
      const indentLength = match[1].length;
      if (indentLength < minIndent) {
        minIndent = indentLength;
      }
    }
  }

  if (minIndent > 0 && minIndent !== Infinity) {
    const indentRegex = new RegExp(`^[ \\t]{${minIndent}}`, 'gm');
    normalized = normalized.replace(indentRegex, '');
  }

  normalized = normalized.replace(/\*\*([^\n*]*[^\s\n*]+[^\n*]*)\*\*([\u4e00-\u9fa5a-zA-Z0-9])/g, '**$1** $2');
  return normalized;
}

export function normalizeSelectedFragment(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, 800);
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
