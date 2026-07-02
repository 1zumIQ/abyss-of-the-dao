'use client';

/* eslint-disable @next/next/no-img-element -- Interactive modal images use native load, selection, and data-provided URLs. */
import { type CSSProperties, type ReactNode, type Ref, type SyntheticEvent, type UIEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  characterPortraitAssetFor,
  displayRealmLabel,
  hasFemalePortraitVariant,
  type CharacterRecord,
  type PortraitVariant,
} from '../domain/character';
import { VERSION_LABELS, type VersionKey } from '../config/versions';
import { DEFAULT_SHARE_MESSAGE, getShareMessageDisplayText, type ShareLandingPayload } from '../domain/share';
import * as ReactMarkdownModule from 'react-markdown';
import type { Components } from 'react-markdown';
import * as remarkBreaksModule from 'remark-breaks';
import type { Plugin, PluggableList } from 'unified';
import type { Root, Text, PhrasingContent } from 'mdast';
import { visit, SKIP } from 'unist-util-visit';
import { FavoriteButton } from './FavoriteButton';
import { ModalVersionSelect } from './ModalVersionSelect';
import { PortraitVariantToggle } from './PortraitVariantToggle';
import { ShareButton } from './ShareButton';
import type { ModalTermLink } from '../navigation/modalTermLinks';

function unwrapDefault<T>(value: unknown): T {
  let current = value;

  while (current && typeof current === 'object' && 'default' in current) {
    const next = (current as { default: unknown }).default;
    if (next === current) break;
    current = next;
  }

  return current as T;
}

const ReactMarkdown = unwrapDefault<typeof ReactMarkdownModule.default>(
  ReactMarkdownModule.default ?? ReactMarkdownModule,
);
const defaultUrlTransform = ReactMarkdownModule.defaultUrlTransform;
const remarkBreaks = unwrapDefault<Plugin<[], Root>>(
  remarkBreaksModule.default ?? remarkBreaksModule,
);

const MOBILE_MODAL_MAX_WIDTH_REM = 45;
const CHARACTER_LINK_PROTOCOL = 'character://';
const LORE_LINK_PROTOCOL = 'lore://';
const SHARE_HIGHLIGHT_PROTOCOL = 'share-highlight://';
const EMPTY_LINKABLE_CHARACTERS: readonly Pick<CharacterRecord, 'name' | 'aliases'>[] = [];

function getMobileModalMaxWidthPx(): number {
  if (typeof window === 'undefined') return MOBILE_MODAL_MAX_WIDTH_REM * 16;
  const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return MOBILE_MODAL_MAX_WIDTH_REM * rootFontSize;
}

/** Build a regex that matches any character name in the given set, longest first. */
function buildNamePattern(names: string[]): RegExp | null {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return null;
  const sorted = unique.sort((a, b) => b.length - a.length);
  const escaped = sorted.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(${escaped.join('|')})`, 'g');
}

/** Allow internal pseudo-protocol links through, sanitize everything else. */
function characterUrlTransform(url: string): string {
  return url.startsWith(CHARACTER_LINK_PROTOCOL) || url.startsWith(LORE_LINK_PROTOCOL) || url.startsWith(SHARE_HIGHLIGHT_PROTOCOL) ? url : defaultUrlTransform(url);
}

/**
 * Remark plugin: converts known terms found in text nodes into links
 * with a pseudo-protocol so they can be intercepted by a custom
 * react-markdown link component.
 */
function remarkTermLinks(namePattern: RegExp, excludeNames: ReadonlySet<string>, protocol: string): Plugin<[], Root, Root> {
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
        // Don't link the current subject's own terms.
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

function normalizeShareHighlightCandidates(fragment: string | undefined): ShareHighlightCandidateGroups {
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

function remarkShareHighlight(candidateGroups: ShareHighlightCandidateGroups): Plugin<[], Root, Root> {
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

export function InfoGrid({ character }: { character: CharacterRecord }) {
  const [isAliasExpanded, setIsAliasExpanded] = useState(false);
  const aliases = character.aliases;
  const hasManyAliases = aliases.length > 1 && aliases.join('、').length > 24;

  const displayAliases = useMemo(() => {
    if (!aliases.length) return '未载';
    if (!hasManyAliases || isAliasExpanded) return aliases.join('、');

    let currentLength = 0;
    const visible: string[] = [];
    for (const alias of aliases) {
      if (currentLength + alias.length > 20 && visible.length >= 1) {
        break;
      }
      visible.push(alias);
      currentLength += alias.length + 1;
    }
    if (visible.length === 0 && aliases.length > 0) {
      visible.push(aliases[0]);
    }
    return visible.join('、');
  }, [aliases, hasManyAliases, isAliasExpanded]);

  const rows = [
    { label: '别名', value: aliases, isAlias: true, isGender: false },
    { label: '世界', value: character.world, isAlias: false, isGender: false },
    { label: '宗门/势力', value: character.affiliation || '未载', isAlias: false, isGender: false },
    { label: '境界', value: displayRealmLabel(character.realm, character.realmTier), isAlias: false, isGender: false },
    { label: '性别', value: character.gender, isAlias: false, isGender: true },
  ];
  const aliasCardClassName = hasManyAliases
    ? 'c-info-grid__alias c-info-grid__alias--has-toggle'
    : 'c-info-grid__alias';

  return (
    <dl className="c-info-grid">
      {rows.map(({ label, value, isAlias, isGender }) => (
        <div key={label} className={isAlias ? aliasCardClassName : (isGender ? 'c-info-grid__gender' : undefined)}>
          <dt>{label}</dt>
          <dd>
            {isAlias ? (
              hasManyAliases ? (
                <>
                  <span>{displayAliases}</span>
                  {!isAliasExpanded && <span className="c-info-grid__alias-ellipsis">...</span>}
                  <button
                    type="button"
                    className="c-info-grid__alias-toggle-btn"
                    onClick={() => setIsAliasExpanded(!isAliasExpanded)}
                  >
                    {isAliasExpanded ? '收起' : '展开'}
                  </button>
                </>
              ) : (
                (value as string[]).join('、') || '未载'
              )
            ) : (
              value as string
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export interface MarkdownSectionProps {
  value: string;
  characterNames: string[];
  excludeNames: ReadonlySet<string> | readonly string[];
  onNavigate?: (name: string) => void;
  onNavigateCharacterLink?: (link: MarkdownTermLink, term: string) => void;
  onNavigateLoreLink?: (link: MarkdownTermLink, term: string) => void;
  linkCharacters?: boolean;
  characterLinks?: readonly MarkdownTermLink[];
  loreLinks?: readonly MarkdownTermLink[];
  excludeLoreTerms?: readonly string[];
  onFragmentSelectionChange?: (fragment: string | null) => void;
  isFragmentShareOpen?: boolean;
  sharedMessageDismissSignal?: number;
  sharedFragment?: string;
  sharedMessage?: string;
  termLinkNavigation?: 'client' | 'document';
}

export type MarkdownTermLink = ModalTermLink;

function IntentPrefetchDetailLink({
  href,
  className,
  children,
}: {
  href: string;
  className: string;
  children: ReactNode;
}) {
  const [shouldPrefetch, setShouldPrefetch] = useState(false);
  const enablePrefetch = useCallback(() => setShouldPrefetch(true), []);

  return (
    <Link
      href={href as import('next').Route}
      className={className}
      prefetch={shouldPrefetch ? null : false}
      onMouseEnter={enablePrefetch}
      onFocus={enablePrefetch}
      onTouchStart={enablePrefetch}
    >
      {children}
    </Link>
  );
}

function linkMapFromTerms(links: readonly MarkdownTermLink[] | undefined): Map<string, MarkdownTermLink> {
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

function SharedFragmentHighlight({
  children,
  message,
  dismissSignal,
  withCommentButton,
}: {
  children: ReactNode;
  message?: string;
  dismissSignal?: number;
  withCommentButton: boolean;
}) {
  const [isMessageOpen, setIsMessageOpen] = useState(false);
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties | undefined>();
  const [popoverPlacement, setPopoverPlacement] = useState<'top' | 'bottom'>('top');
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLSpanElement>(null);
  const lastDismissSignalRef = useRef(dismissSignal);

  useEffect(() => {
    if (dismissSignal === undefined || lastDismissSignalRef.current === dismissSignal) return;
    lastDismissSignalRef.current = dismissSignal;
    setIsMessageOpen(false);
    setPopoverStyle(undefined);
  }, [dismissSignal]);

  useEffect(() => {
    if (!isMessageOpen) return;

    function updatePopoverPosition() {
      const button = buttonRef.current;
      const popover = popoverRef.current;
      if (!button || !popover) return;

      const buttonRect = button.getBoundingClientRect();
      const popoverRect = popover.getBoundingClientRect();
      const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
      const margin = rootFontSize * 0.75;
      const gap = rootFontSize * 0.5;
      const viewport = window.visualViewport;
      const viewportLeft = viewport?.offsetLeft ?? 0;
      const viewportTop = viewport?.offsetTop ?? 0;
      const viewportWidth = viewport?.width ?? window.innerWidth;
      const viewportHeight = viewport?.height ?? window.innerHeight;
      const minLeft = viewportLeft + margin;
      const minTop = viewportTop + margin;
      const maxLeft = viewportLeft + viewportWidth - popoverRect.width - margin;
      const maxTop = viewportTop + viewportHeight - popoverRect.height - margin;
      const spaceAbove = buttonRect.top - viewportTop - margin - gap;
      const spaceBelow = viewportTop + viewportHeight - buttonRect.bottom - margin - gap;
      const nextPlacement = spaceAbove >= popoverRect.height || spaceAbove >= spaceBelow ? 'top' : 'bottom';
      const centeredLeft = buttonRect.left + buttonRect.width / 2 - popoverRect.width / 2;
      const preferredTop = nextPlacement === 'top' ? buttonRect.top - popoverRect.height - gap : buttonRect.bottom + gap;
      const nextLeft = Math.min(Math.max(centeredLeft, minLeft), Math.max(minLeft, maxLeft));
      const nextTop = Math.min(Math.max(preferredTop, minTop), Math.max(minTop, maxTop));

      setPopoverPlacement(nextPlacement);
      setPopoverStyle({
        position: 'fixed',
        left: `${nextLeft}px`,
        top: `${nextTop}px`,
        right: 'auto',
        bottom: 'auto',
      });
    }

    const frame = window.requestAnimationFrame(updatePopoverPosition);
    window.addEventListener('resize', updatePopoverPosition);
    window.addEventListener('scroll', updatePopoverPosition, true);

    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener('resize', updatePopoverPosition);
      window.removeEventListener('scroll', updatePopoverPosition, true);
    };
  }, [isMessageOpen]);

  const messagePopover = isMessageOpen && typeof document !== 'undefined'
    ? createPortal(
        <span
          ref={popoverRef}
          className="c-shared-message-popover"
          data-placement={popoverPlacement}
          role="status"
          style={{
            position: 'fixed',
            left: popoverStyle?.left ?? 0,
            top: popoverStyle?.top ?? 0,
            right: 'auto',
            bottom: 'auto',
            visibility: popoverStyle ? 'visible' : 'hidden',
          }}
        >
          {message ?? DEFAULT_SHARE_MESSAGE}
        </span>,
        document.body,
      )
    : null;

  return (
    <mark className="c-shared-fragment-highlight">
      {children}
      {withCommentButton ? (
        <span className="c-shared-comment-anchor">
          <Button
            ref={buttonRef}
            type="button"
            variant="ghost"
            size="icon"
            className="c-icon-button c-shared-message-button"
            aria-label="查看分享评论"
            aria-expanded={isMessageOpen}
            onClick={(event) => {
              event.preventDefault();
              event.stopPropagation();
              const nextOpen = !isMessageOpen;
              if (nextOpen) setPopoverStyle(undefined);
              setIsMessageOpen(nextOpen);
            }}
          >
            <MessageCircle aria-hidden="true" className="size-4" />
          </Button>
          {messagePopover}
        </span>
      ) : null}
    </mark>
  );
}

/**
 * Strip leading whitespace from each line so that YAML-style indented content
 * (e.g. `    - list item`) is parsed as proper Markdown instead of code blocks.
 * We calculate the common minimum indentation of all non-empty lines and strip only that,
 * preserving the relative indentation of nested list items.
 */
function normalizeMarkdown(text: string): string {
  if (!text) return text;

  // Replace non-breaking spaces and ideographic spaces with regular spaces
  // This ensures markdown parsers correctly identify list items like `1. Item`
  let normalized = text.replace(/[\u00A0\u3000]/g, ' ');

  const lines = normalized.split('\n');

  // Find the minimum indentation of non-empty lines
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

  // Insert space after closing ** if followed immediately by Chinese or alphanumeric character
  normalized = normalized.replace(/\*\*([^\n*]*[^\s\n*]+[^\n*]*)\*\*([\u4e00-\u9fa5a-zA-Z0-9])/g, '**$1** $2');
  return normalized;
}


function canUseDesktopFragmentShare(): boolean {
  if (typeof window === 'undefined') return false;
  const hasFinePointer = window.matchMedia?.('(pointer: fine)').matches ?? true;
  return hasFinePointer && window.innerWidth > getMobileModalMaxWidthPx();
}

function nodeElement(node: Node): Element | null {
  return node instanceof Element ? node : node.parentElement;
}

function selectionWithinElement(selection: Selection, element: HTMLElement): boolean {
  if (!selection.rangeCount) return false;
  const range = selection.getRangeAt(0);
  const start = nodeElement(range.startContainer);
  const end = nodeElement(range.endContainer);
  return Boolean(start && end && element.contains(start) && element.contains(end));
}

function normalizeSelectedFragment(text: string): string {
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

export function MarkdownSection({
  value,
  characterNames,
  excludeNames,
  onNavigate = noopNavigate,
  linkCharacters = true,
  onFragmentSelectionChange,
  isFragmentShareOpen = false,
  sharedMessageDismissSignal,
  sharedFragment,
  sharedMessage,
  characterLinks,
  loreLinks,
  excludeLoreTerms = [],
  onNavigateCharacterLink,
  onNavigateLoreLink,
  termLinkNavigation = 'client',
}: MarkdownSectionProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const normalized = useMemo(() => normalizeMarkdown(value), [value]);
  const characterLinkByTerm = useMemo(() => linkMapFromTerms(characterLinks), [characterLinks]);
  const loreLinkByTerm = useMemo(() => linkMapFromTerms(loreLinks), [loreLinks]);
  const characterTermNames = useMemo(
    () => (characterLinkByTerm.size > 0 ? Array.from(characterLinkByTerm.keys()) : characterNames),
    [characterLinkByTerm, characterNames],
  );
  const characterExcludeNames = useMemo(
    () => (excludeNames instanceof Set ? excludeNames : new Set(excludeNames)),
    [excludeNames],
  );
  const loreExcludeNames = useMemo(() => new Set(excludeLoreTerms), [excludeLoreTerms]);
  const namePattern = useMemo(() => buildNamePattern(characterTermNames), [characterTermNames]);
  const loreNamePattern = useMemo(() => buildNamePattern(Array.from(loreLinkByTerm.keys())), [loreLinkByTerm]);
  const shareHighlightCandidates = useMemo(() => normalizeShareHighlightCandidates(sharedFragment), [sharedFragment]);
  const remarkPlugins = useMemo(() => {
    const plugins: PluggableList = [remarkBreaks];
    if (shareHighlightCandidates.length > 0) {
      plugins.push(remarkShareHighlight(shareHighlightCandidates));
    }
    if (linkCharacters && namePattern) {
      plugins.push(remarkTermLinks(namePattern, characterExcludeNames, CHARACTER_LINK_PROTOCOL));
    }
    if (loreNamePattern) {
      plugins.push(remarkTermLinks(loreNamePattern, loreExcludeNames, LORE_LINK_PROTOCOL));
    }
    return plugins;
  }, [characterExcludeNames, linkCharacters, loreExcludeNames, loreNamePattern, namePattern, shareHighlightCandidates]);

  const components = useMemo<Components>(
    () => ({
      h1: 'h4',
      h2: 'h4',
      h3: 'h4',
      h4: 'h4',
      h5: 'h4',
      h6: 'h4',
      a: ({ href, children }: { href?: string; children?: ReactNode }) => {
        if (href?.startsWith(SHARE_HIGHLIGHT_PROTOCOL)) {
          return (
            <SharedFragmentHighlight
              message={sharedMessage}
              dismissSignal={sharedMessageDismissSignal}
              withCommentButton={href === `${SHARE_HIGHLIGHT_PROTOCOL}comment`}
            >
              {children}
            </SharedFragmentHighlight>
          );
        }
        if (href?.startsWith(CHARACTER_LINK_PROTOCOL)) {
          const name = decodeURIComponent(href.slice(CHARACTER_LINK_PROTOCOL.length));
          const characterLink = characterLinkByTerm.get(name);
          if (characterLink) {
            if (onNavigateCharacterLink) {
              return (
                <a
                  href={characterLink.href}
                  className="c-character-link"
                  onClick={(event) => {
                    event.preventDefault();
                    onNavigateCharacterLink(characterLink, name);
                  }}
                >
                  {children}
                </a>
              );
            }
            if (termLinkNavigation === 'document') {
              return (
                <a href={characterLink.href} className="c-character-link">
                  {children}
                </a>
              );
            }
            return (
              <IntentPrefetchDetailLink href={characterLink.href} className="c-character-link">
                {children}
              </IntentPrefetchDetailLink>
            );
          }
          return (
            <a
              className="c-character-link"
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.preventDefault();
                onNavigate(name);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onNavigate(name);
                }
              }}
            >
              {children}
            </a>
          );
        }
        if (href?.startsWith(LORE_LINK_PROTOCOL)) {
          const term = decodeURIComponent(href.slice(LORE_LINK_PROTOCOL.length));
          const loreLink = loreLinkByTerm.get(term);
          if (loreLink) {
            if (onNavigateLoreLink) {
              return (
                <a
                  href={loreLink.href}
                  className="c-lore-link"
                  onClick={(event) => {
                    event.preventDefault();
                    onNavigateLoreLink(loreLink, term);
                  }}
                >
                  {children}
                </a>
              );
            }
            if (termLinkNavigation === 'document') {
              return (
                <a href={loreLink.href} className="c-lore-link">
                  {children}
                </a>
              );
            }
            return (
              <IntentPrefetchDetailLink href={loreLink.href} className="c-lore-link">
                {children}
              </IntentPrefetchDetailLink>
            );
          }
        }
        return <a href={href}>{children}</a>;
      },
    }),
    [characterLinkByTerm, loreLinkByTerm, onNavigate, onNavigateCharacterLink, onNavigateLoreLink, sharedMessage, sharedMessageDismissSignal, termLinkNavigation],
  );

  const updateFragmentSelection = useCallback(() => {
    if (!value) return;
    if (!onFragmentSelectionChange) return;
    if (isFragmentShareOpen) return;
    const section = sectionRef.current;
    const selection = window.getSelection();
    if (!section || !selection || selection.isCollapsed || !canUseDesktopFragmentShare() || !selectionWithinElement(selection, section)) {
      onFragmentSelectionChange(null);
      return;
    }

    const text = normalizeSelectedFragment(selection.toString());
    if (Array.from(text).length < 2) {
      onFragmentSelectionChange(null);
      return;
    }

    onFragmentSelectionChange(text);
  }, [isFragmentShareOpen, onFragmentSelectionChange, value]);

  useEffect(() => {
    if (!value) return;
    if (!onFragmentSelectionChange) return;
    if (isFragmentShareOpen) return;

    const handleSelectionChange = () => {
      window.setTimeout(updateFragmentSelection, 0);
    };

    document.addEventListener('selectionchange', handleSelectionChange);

    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, [isFragmentShareOpen, onFragmentSelectionChange, updateFragmentSelection, value]);

  if (!value) return null;

  return (
    <section
      ref={sectionRef}
      className="c-character-modal__markdown-section"
      onMouseUp={() => window.setTimeout(updateFragmentSelection, 0)}
      onKeyUp={updateFragmentSelection}
    >
      <div className="c-markdown-body">
        <ReactMarkdown
          remarkPlugins={remarkPlugins}
          components={components}
          urlTransform={characterUrlTransform}
        >
          {normalized}
        </ReactMarkdown>
      </div>
    </section>
  );
}

export interface CharacterDetailContentProps {
  character: CharacterRecord;
  version: VersionKey;
  linkableCharacters?: readonly Pick<CharacterRecord, 'name' | 'aliases'>[];
  navigationCharacters?: readonly Pick<CharacterRecord, 'name' | 'aliases'>[];
  favorite: boolean;
  onToggleFavorite?: (name: string) => void;
  onVersionChange?: (version: VersionKey, characterName: string) => void;
  availableVersions?: readonly VersionKey[];
  onNavigate?: (name: string) => void;
  onNavigateLoreLink?: (link: MarkdownTermLink, term: string) => void;
  loreLinks?: readonly MarkdownTermLink[];
  shareLanding?: ShareLandingPayload;
  onFragmentSelectionChange?: (fragment: string | null) => void;
  isFragmentShareOpen?: boolean;
  sharedMessageDismissSignal?: number;
  className?: string;
  showDesktopActions?: boolean;
  showVersionSelect?: boolean;
  linkCharacters?: boolean;
  mediaStyle?: CSSProperties;
  imageFailed?: boolean;
  imageRef?: Ref<HTMLImageElement>;
  imagePreviewButtonRef?: Ref<HTMLButtonElement>;
  onImageLoad?: (event: SyntheticEvent<HTMLImageElement>) => void;
  onImageError?: () => void;
  onOpenImagePreview?: () => void;
  contentRef?: Ref<HTMLDivElement>;
  contentClassName?: string;
  onContentScroll?: (event: UIEvent<HTMLDivElement>) => void;
  summaryRef?: Ref<HTMLDivElement>;
  mobileActionMenu?: ReactNode;
  isLargeImageLoaded?: boolean;
  activePortraitVariant?: PortraitVariant;
  sharePortraitVariant?: PortraitVariant;
  onPortraitVariantChange?: (variant: PortraitVariant) => void;
  portraitFallbackLayer?: {
    image: string;
    blurImage?: string;
    isReleasing: boolean;
  } | null;
}

const noopToggleFavorite: NonNullable<CharacterDetailContentProps['onToggleFavorite']> = () => {};
const noopVersionChange: NonNullable<CharacterDetailContentProps['onVersionChange']> = () => {};
const noopNavigate: NonNullable<CharacterDetailContentProps['onNavigate']> = () => {};

export function CharacterDetailContent({
  character,
  version,
  linkableCharacters,
  navigationCharacters,
  favorite,
  onToggleFavorite = noopToggleFavorite,
  onVersionChange = noopVersionChange,
  availableVersions,
  onNavigate = noopNavigate,
  onNavigateLoreLink,
  loreLinks,
  shareLanding,
  onFragmentSelectionChange,
  isFragmentShareOpen = false,
  sharedMessageDismissSignal,
  className,
  showDesktopActions = true,
  showVersionSelect = true,
  linkCharacters = true,
  mediaStyle,
  imageFailed = false,
  imageRef,
  imagePreviewButtonRef,
  onImageLoad,
  onImageError,
  onOpenImagePreview,
  contentRef,
  contentClassName,
  onContentScroll,
  summaryRef,
  mobileActionMenu,
  isLargeImageLoaded = true,
  activePortraitVariant,
  sharePortraitVariant,
  onPortraitVariantChange,
  portraitFallbackLayer,
}: CharacterDetailContentProps) {
  const effectiveLinkableCharacters = linkableCharacters ?? navigationCharacters ?? EMPTY_LINKABLE_CHARACTERS;
  const allMatchableNames = useMemo(() => {
    const names: string[] = [];
    for (const item of effectiveLinkableCharacters) {
      names.push(item.name);
      for (const alias of item.aliases) {
        if (alias) names.push(alias);
      }
    }
    return names;
  }, [effectiveLinkableCharacters]);

  const currentExcludeNames = useMemo(
    () => new Set([character.name, ...character.aliases.filter(Boolean)]),
    [character],
  );
  const activeShareLanding = shareLanding?.name === character.name && shareLanding.version === version
    ? shareLanding
    : undefined;
  const effectivePortraitVariant = activePortraitVariant ?? activeShareLanding?.portrait ?? 'male';
  const portraitAsset = characterPortraitAssetFor(character, effectivePortraitVariant);
  const showPortraitToggle = hasFemalePortraitVariant(character);
  const charImage = portraitAsset.image;
  const sharedFragment = activeShareLanding?.fragment?.trim();
  const sharedMessage = activeShareLanding ? getShareMessageDisplayText(activeShareLanding.message) : undefined;
  const modalImage = charImage && !imageFailed ? (
    <>
      <div
        className="c-character-modal__media-blur-bg"
        style={{ backgroundImage: `url(${portraitAsset.imageThumb || charImage})` }}
      />
      {portraitAsset.imageThumb ? (
        <img
          src={portraitAsset.imageThumb}
          alt=""
          className={`c-character-modal__media-image--thumb ${isLargeImageLoaded ? 'is-hidden' : ''}`}
          aria-hidden="true"
        />
      ) : null}
      <img
        ref={imageRef}
        src={charImage}
        alt={character.name}
        className={`c-character-modal__media-image--large ${isLargeImageLoaded ? 'is-loaded' : ''}`}
        onLoad={onImageLoad}
        onError={onImageError}
      />
    </>
  ) : null;

  return (
    <div className={['c-character-detail-content', className].filter(Boolean).join(' ')}>
      {showDesktopActions ? (
        <div className="c-character-detail-content__actions">
          <ShareButton characterName={character.name} version={version} portrait={sharePortraitVariant} />
          <FavoriteButton
            characterName={character.name}
            favorite={favorite}
            onToggleFavorite={onToggleFavorite}
            className="c-character-modal__control-btn"
          />
        </div>
      ) : null}

      <div className="c-character-modal__media" style={mediaStyle}>
        {portraitFallbackLayer ? (
          <div
            className={`c-character-modal__portrait-fallback${portraitFallbackLayer.isReleasing ? ' is-releasing' : ''}`}
            aria-hidden="true"
          >
            {portraitFallbackLayer.blurImage ? (
              <div
                className="c-character-modal__portrait-fallback-blur"
                style={{ backgroundImage: `url(${portraitFallbackLayer.blurImage})` }}
              />
            ) : null}
            <img
              src={portraitFallbackLayer.image}
              alt=""
              className="c-character-modal__portrait-fallback-image"
            />
          </div>
        ) : null}
        {modalImage ? (
          onOpenImagePreview ? (
            <button
              ref={imagePreviewButtonRef}
              type="button"
              className="c-character-modal__media-preview-trigger"
              aria-label={`预览 ${character.name} 大图`}
              onClick={onOpenImagePreview}
            >
              {modalImage}
            </button>
          ) : (
            modalImage
          )
        ) : (
          <div className="c-text-avatar c-text-avatar--large">{character.name.slice(0, 2)}</div>
        )}
        {showPortraitToggle ? (
          <PortraitVariantToggle
            activeVariant={effectivePortraitVariant}
            onChange={onPortraitVariantChange}
            className="c-character-modal__portrait-switch"
          />
        ) : null}
      </div>

      <div
        ref={contentRef}
        className={['c-character-modal__content', contentClassName].filter(Boolean).join(' ')}
        onScroll={onContentScroll}
      >
        {mobileActionMenu}
        <div ref={summaryRef} className="c-character-modal__summary">
          <div className="c-character-modal__header">
            <div className="c-character-modal__title-stack">
              <div className="c-character-modal__title-row">
                <h2>{character.name}</h2>
                <span className="c-character-card__gender-symbol" aria-label={`性别：${character.gender}`} title={`性别：${character.gender}`}>
                  {{ 男: '♂', 女: '♀', 未知: '?' }[character.gender] ?? '?'}
                </span>
                {showVersionSelect ? (
                  <ModalVersionSelect
                    version={version}
                    availableVersions={availableVersions}
                    onVersionChange={(nextVersion) => onVersionChange(nextVersion, character.name)}
                  />
                ) : (
                  <span className="c-character-modal__version-tag c-character-modal__version-tag--static">
                    {VERSION_LABELS[version]}
                  </span>
                )}
              </div>
            </div>
          </div>
          <InfoGrid character={character} />
        </div>
        <MarkdownSection
          value={character.rawText}
          characterNames={allMatchableNames}
          excludeNames={currentExcludeNames}
          onNavigate={onNavigate}
          onNavigateLoreLink={onNavigateLoreLink}
          linkCharacters={linkCharacters}
          loreLinks={loreLinks}
          onFragmentSelectionChange={onFragmentSelectionChange}
          isFragmentShareOpen={isFragmentShareOpen}
          sharedMessageDismissSignal={sharedMessageDismissSignal}
          sharedFragment={sharedFragment}
          sharedMessage={sharedMessage}
        />
      </div>
    </div>
  );
}
