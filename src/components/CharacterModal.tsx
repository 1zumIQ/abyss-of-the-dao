/* eslint-disable @next/next/no-img-element -- Interactive modal images use native load, preload, zoom, and drag behavior. */
import { type CSSProperties, type ReactNode, type SyntheticEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeft, ChevronLeft, ChevronRight, ChevronUp, EllipsisVertical, MessageCircle, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { characterImageFor, displayRealmLabel } from '../domain/character';
import type { CharacterRecord } from '../domain/character';
import type { VersionKey } from '../config/versions';
import { DEFAULT_SHARE_MESSAGE, getShareMessageDisplayText, type ShareLandingPayload } from '../domain/share';
import * as ReactMarkdownModule from 'react-markdown';
import type { Components } from 'react-markdown';
import * as remarkBreaksModule from 'remark-breaks';
import type { Plugin, PluggableList } from 'unified';
import type { Root, Text, PhrasingContent } from 'mdast';
import { visit, SKIP } from 'unist-util-visit';
import { FavoriteButton } from './FavoriteButton';
import { ModalVersionSelect } from './ModalVersionSelect';
import { ShareButton } from './ShareButton';

interface CharacterModalProps {
  character: CharacterRecord;
  allCharacters: CharacterRecord[];
  filteredCharacters: CharacterRecord[];
  version: VersionKey;
  onVersionChange: (value: VersionKey, characterName: string) => void;
  onClose: () => void;
  favoriteNames: Set<string>;
  onToggleFavorite: (name: string) => void;
  onSelectCharacter?: (character: CharacterRecord) => void;
  shareLanding?: ShareLandingPayload;
}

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


const FOCUSABLE_SELECTOR = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), summary, [tabindex]:not([tabindex="-1"])';
const DEFAULT_MODAL_MEDIA_ASPECT = 0.667;
const MIN_MODAL_MEDIA_ASPECT = 0.62;
const MAX_MODAL_MEDIA_ASPECT = 0.78;
const MOBILE_MODAL_MAX_WIDTH_REM = 45;
const MOBILE_EXPAND_SCROLL_TOLERANCE = 2;
const MOBILE_COLLAPSE_TRANSITION_MS = 840;

type ModalMediaStyle = CSSProperties & {
  '--modal-media-aspect': string;
  '--modal-image-aspect': string;
  '--modal-image-height-ratio': string;
};

type ModalAnimationState =
  | 'is-idle'
  | 'is-exit-left'
  | 'is-exit-right'
  | 'is-enter-left'
  | 'is-enter-right'
  | 'is-resetting'
  | 'is-exit-left-swipe'
  | 'is-exit-right-swipe'
  | 'is-enter-swipe';

function clampModalMediaAspect(width: number, height: number): number {
  if (width <= 0 || height <= 0) return DEFAULT_MODAL_MEDIA_ASPECT;
  return Math.min(MAX_MODAL_MEDIA_ASPECT, Math.max(MIN_MODAL_MEDIA_ASPECT, width / height));
}

function getModalImageAspect(width: number, height: number): number {
  if (width <= 0 || height <= 0) return DEFAULT_MODAL_MEDIA_ASPECT;
  return width / height;
}

function formatModalMediaAspect(aspect: number): string {
  return aspect.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

function isMobileModalViewport(): boolean {
  return typeof window !== 'undefined' && window.innerWidth <= getMobileModalMaxWidthPx();
}

function getMobileModalMaxWidthPx(): number {
  if (typeof window === 'undefined') return MOBILE_MODAL_MAX_WIDTH_REM * 16;
  const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return MOBILE_MODAL_MAX_WIDTH_REM * rootFontSize;
}

// --- Character name linking via remark plugin ---

const CHARACTER_LINK_PROTOCOL = 'character://';
const SHARE_HIGHLIGHT_PROTOCOL = 'share-highlight://';

/** Build a regex that matches any character name in the given set, longest first. */
function buildNamePattern(names: string[]): RegExp | null {
  const unique = [...new Set(names.filter(Boolean))];
  if (unique.length === 0) return null;
  const sorted = unique.sort((a, b) => b.length - a.length);
  const escaped = sorted.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  return new RegExp(`(${escaped.join('|')})`, 'g');
}

/** Allow character: protocol links through, sanitize everything else. */
function characterUrlTransform(url: string): string {
  return url.startsWith(CHARACTER_LINK_PROTOCOL) || url.startsWith(SHARE_HIGHLIGHT_PROTOCOL) ? url : defaultUrlTransform(url);
}

/**
 * Remark plugin: converts character names found in text nodes into links
 * with a `character:` protocol so they can be intercepted by a custom
 * react-markdown link component.
 */
function remarkCharacterLinks(namePattern: RegExp, excludeNames: ReadonlySet<string>): Plugin<[], Root, Root> {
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
        // Don't link the current character's own name or aliases
        if (excludeNames.has(name)) continue;
        const start = match.index;
        if (start > lastIndex) {
          parts.push({ type: 'text', value: text.slice(lastIndex, start) });
        }
        parts.push({
          type: 'link',
          url: `${CHARACTER_LINK_PROTOCOL}${name}`,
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

function normalizeShareHighlightCandidates(fragment: string | undefined): string[] {
  if (!fragment) return [];
  const candidates = fragment
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => stripShareFragmentMarkdown(line.trim()))
    .filter((line) => Array.from(line).length >= 2);
  return [...new Set(candidates)].sort((a, b) => b.length - a.length);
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

function remarkShareHighlight(candidates: string[]): Plugin<[], Root, Root> {
  return () => (tree: Root) => {
    let insertedCommentButton = false;

    visit(tree, (node) => {
      if (!isShareHighlightParent(node) || hasDirectLinkChild(node.children)) return;

      const text = node.children.map(phrasingText).join('');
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

export function CharacterModal({
  character: initialCharacter,
  allCharacters,
  filteredCharacters,
  version,
  onVersionChange,
  onClose,
  favoriteNames,
  onToggleFavorite,
  onSelectCharacter,
  shareLanding,
}: CharacterModalProps) {
  const [prevInitialCharacter, setPrevInitialCharacter] = useState(initialCharacter);
  const [history, setHistory] = useState<CharacterRecord[]>([initialCharacter]);
  const [animState, setAnimState] = useState<ModalAnimationState>('is-idle');
  const [dragX, setDragX] = useState(0);
  const [isDraggingCard, setIsDraggingCard] = useState(false);
  const [lastSwipeDirection, setLastSwipeDirection] = useState<'left' | 'right' | null>(null);

  const gestureType = useRef<'none' | 'horizontal' | 'vertical'>('none');

  if (initialCharacter !== prevInitialCharacter) {
    setPrevInitialCharacter(initialCharacter);
    setHistory([initialCharacter]);
  }

  const character = history[history.length - 1];
  const canGoBack = history.length > 1;

  const characterMap = useMemo(() => {
    const map = new Map<string, CharacterRecord>();
    for (const c of allCharacters) {
      map.set(c.name, c);
      for (const alias of c.aliases) {
        if (!map.has(alias)) map.set(alias, c);
      }
    }
    return map;
  }, [allCharacters]);

  /** All matchable names: primary names + aliases from every character. */
  const allMatchableNames = useMemo(() => {
    const names: string[] = [];
    for (const c of allCharacters) {
      names.push(c.name);
      for (const alias of c.aliases) {
        if (alias) names.push(alias);
      }
    }
    return names;
  }, [allCharacters]);

  /** Names to exclude from linking (current character's name + aliases). */
  const currentExcludeNames = useMemo(
    () => new Set([character.name, ...character.aliases.filter(Boolean)]),
    [character],
  );

  const navigateTo = useCallback(
    (name: string) => {
      const target = characterMap.get(name);
      if (target && target.name !== character.name) {
        setHistory((prev) => [...prev, target]);
      }
    },
    [character.name, characterMap],
  );

  const goBack = useCallback(() => {
    setHistory((prev) => (prev.length > 1 ? prev.slice(0, -1) : prev));
  }, []);

  const currentIndex = useMemo(() => {
    if (!filteredCharacters || filteredCharacters.length === 0) return -1;
    for (let i = history.length - 1; i >= 0; i--) {
      const idx = filteredCharacters.findIndex((c) => c.id === history[i].id);
      if (idx !== -1) return idx;
    }
    return -1;
  }, [filteredCharacters, history]);

  const handlePrev = useCallback(() => {
    if (animState !== 'is-idle') return;
    if (currentIndex === -1 || !filteredCharacters || filteredCharacters.length <= 1) return;
    const prevIndex = (currentIndex - 1 + filteredCharacters.length) % filteredCharacters.length;
    setAnimState('is-exit-right');
    setTimeout(() => {
      onSelectCharacter?.(filteredCharacters[prevIndex]);
      setAnimState('is-enter-left');
    }, 240);
  }, [currentIndex, filteredCharacters, onSelectCharacter, animState]);

  const handleNext = useCallback(() => {
    if (animState !== 'is-idle') return;
    if (currentIndex === -1 || !filteredCharacters || filteredCharacters.length <= 1) return;
    const nextIndex = (currentIndex + 1) % filteredCharacters.length;
    setAnimState('is-exit-left');
    setTimeout(() => {
      onSelectCharacter?.(filteredCharacters[nextIndex]);
      setAnimState('is-enter-right');
    }, 240);
  }, [currentIndex, filteredCharacters, onSelectCharacter, animState]);

  const handleNextSwipe = useCallback(() => {
    if (currentIndex === -1 || !filteredCharacters || filteredCharacters.length <= 1) {
      setDragX(0);
      return;
    }
    const nextIndex = (currentIndex + 1) % filteredCharacters.length;
    setAnimState('is-exit-left-swipe');
    setDragX(-window.innerWidth);
    setTimeout(() => {
      onSelectCharacter?.(filteredCharacters[nextIndex]);
      setDragX(0);
      setAnimState('is-enter-swipe');
      setLastSwipeDirection(null);
    }, 240);
  }, [currentIndex, filteredCharacters, onSelectCharacter]);

  const handlePrevSwipe = useCallback(() => {
    if (currentIndex === -1 || !filteredCharacters || filteredCharacters.length <= 1) {
      setDragX(0);
      return;
    }
    const prevIndex = (currentIndex - 1 + filteredCharacters.length) % filteredCharacters.length;
    setAnimState('is-exit-right-swipe');
    setDragX(window.innerWidth);
    setTimeout(() => {
      onSelectCharacter?.(filteredCharacters[prevIndex]);
      setDragX(0);
      setAnimState('is-enter-swipe');
      setLastSwipeDirection(null);
    }, 240);
  }, [currentIndex, filteredCharacters, onSelectCharacter]);

  const progress = useMemo(() => {
    if (typeof window === 'undefined') return 0;
    return Math.min(1, Math.abs(dragX) / 120);
  }, [dragX]);

  const incomingCharacter = useMemo(() => {
    if (!filteredCharacters || filteredCharacters.length <= 1) return null;
    let dir: 'left' | 'right' | null = null;
    if (dragX < 0 || animState === 'is-exit-left-swipe') {
      dir = 'left';
    } else if (dragX > 0 || animState === 'is-exit-right-swipe') {
      dir = 'right';
    } else if (animState === 'is-resetting') {
      dir = lastSwipeDirection;
    }

    if (dir === 'left') {
      const idx = (currentIndex + 1) % filteredCharacters.length;
      return filteredCharacters[idx];
    }
    if (dir === 'right') {
      const idx = (currentIndex - 1 + filteredCharacters.length) % filteredCharacters.length;
      return filteredCharacters[idx];
    }
    return null;
  }, [dragX, animState, currentIndex, filteredCharacters, lastSwipeDirection]);

  const fgStyle = useMemo<CSSProperties>(() => {
    if (!isMobileModalViewport()) return {};
    const style: CSSProperties = {};
    if (isDraggingCard || animState === 'is-resetting' || animState === 'is-exit-left-swipe' || animState === 'is-exit-right-swipe') {
      style.transform = `translateX(${dragX}px) rotate(${dragX * 0.04}deg)`;
      style.opacity = 1 - Math.abs(dragX) / (window.innerWidth * 1.5);
      if (isDraggingCard) {
        style.transition = 'none';
      } else if (animState === 'is-resetting') {
        style.transition = 'transform 0.2s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.2s ease';
      } else {
        style.transition = 'transform 0.24s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.24s ease';
      }
    }
    return style;
  }, [dragX, isDraggingCard, animState]);

  const bgStyle = useMemo<CSSProperties>(() => {
    if (!isMobileModalViewport()) return {};
    const scale = 0.92 + 0.08 * progress;
    const opacity = progress;
    const style: CSSProperties = {
      transform: `scale(${scale})`,
      opacity: opacity,
    };
    if (isDraggingCard) {
      style.transition = 'none';
    } else {
      style.transition = 'transform 0.24s cubic-bezier(0.16, 1, 0.3, 1), opacity 0.24s ease';
    }
    return style;
  }, [progress, isDraggingCard]);

  const nextImage = useMemo(() => {
    if (currentIndex === -1 || !filteredCharacters || filteredCharacters.length <= 1) return null;
    const nextChar = filteredCharacters[(currentIndex + 1) % filteredCharacters.length];
    return characterImageFor(nextChar, version);
  }, [currentIndex, filteredCharacters, version]);

  const prevImage = useMemo(() => {
    if (currentIndex === -1 || !filteredCharacters || filteredCharacters.length <= 1) return null;
    const prevChar = filteredCharacters[(currentIndex - 1 + filteredCharacters.length) % filteredCharacters.length];
    return characterImageFor(prevChar, version);
  }, [currentIndex, filteredCharacters, version]);

  const image = characterImageFor(character, version);
  const characterStateKey = `${version}:${character.id}:${character.name}:${image ?? ''}`;
  const [imageFailed, setImageFailed] = useState(false);
  const [mediaAspect, setMediaAspect] = useState(DEFAULT_MODAL_MEDIA_ASPECT);
  const [imageAspect, setImageAspect] = useState(DEFAULT_MODAL_MEDIA_ASPECT);
  const [previousCharacterStateKey, setPreviousCharacterStateKey] = useState(characterStateKey);
  const imgRef = useRef<HTMLImageElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLElement>(null);
  const priorFocusRef = useRef<HTMLElement | null>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const [selectedShareFragment, setSelectedShareFragment] = useState<string | null>(null);
  const [isShareDialogOpen, setIsShareDialogOpen] = useState(false);
  const [isActionDrawerOpen, setIsActionDrawerOpen] = useState(false);

  const [isCollapsed, setIsCollapsed] = useState(false);
  const [isExpanding, setIsExpanding] = useState(false);
  const [isCollapsing, setIsCollapsing] = useState(false);
  const touchStartX = useRef(0);
  const touchStartY = useRef(0);
  const expandTransitionTimeout = useRef<number | null>(null);
  const collapseTransitionTimeout = useRef<number | null>(null);
  const anchorCache = useRef(0);
  const transitionGuard = useRef(false);

  const clearExpandTransition = useCallback(() => {
    if (expandTransitionTimeout.current == null) return;
    window.clearTimeout(expandTransitionTimeout.current);
    expandTransitionTimeout.current = null;
  }, []);

  const clearCollapseTransition = useCallback(() => {
    if (collapseTransitionTimeout.current == null) return;
    window.clearTimeout(collapseTransitionTimeout.current);
    collapseTransitionTimeout.current = null;
  }, []);

  const handleShareDialogOpenChange = useCallback((open: boolean) => {
    setIsShareDialogOpen(open);
    if (open) setIsActionDrawerOpen(false);
  }, []);

  const handleCardMouseDown = useCallback((event: React.MouseEvent<HTMLElement>) => {
    if (!isActionDrawerOpen) return;
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest('.c-character-modal__mobile-action-menu')) return;
    if (target.closest('.c-character-modal__action-drawer')) return;
    setIsActionDrawerOpen(false);
  }, [isActionDrawerOpen]);

  const computeAnchor = useCallback(() => {
    const summary = summaryRef.current;
    const content = contentRef.current;
    if (!summary || !content) return 0;
    const contentPaddingTop = Number.parseFloat(getComputedStyle(content).paddingTop) || 0;
    return summary.offsetHeight + contentPaddingTop;
  }, []);

  const updateAnchorCache = useCallback(() => {
    anchorCache.current = computeAnchor();
    return anchorCache.current;
  }, [computeAnchor]);

  /** Return the cached anchor value for hot-path scroll handlers. */
  const getMobileSummaryAnchor = useCallback(() => {
    // Use the cached value if available; fall back to live computation.
    return anchorCache.current || computeAnchor();
  }, [computeAnchor]);

  const focusDialogOutsideSummary = useCallback(() => {
    const activeElement = document.activeElement;
    if (
      activeElement instanceof HTMLElement &&
      (summaryRef.current?.contains(activeElement) || activeElement === closeButtonRef.current)
    ) {
      dialogRef.current?.focus({ preventScroll: true });
    }
  }, []);

  const snapContentToDetailsAnchor = useCallback((behavior: ScrollBehavior = 'auto') => {
    const content = contentRef.current;
    // Always recompute the anchor for snapping to catch layout changes.
    const anchor = updateAnchorCache();
    if (content && anchor > 0) {
      content.style.setProperty('--modal-summary-anchor', `${anchor}px`);
      // Only snap/scroll if the current scroll position is less than or equal to the anchor
      // to avoid jumping back after the user has scrolled past it.
      if (content.scrollTop <= anchor) {
        if (typeof content.scrollTo === 'function') {
          try {
            content.scrollTo({ top: anchor, behavior });
            return;
          } catch {
            // Fall back for DOM implementations without smooth scroll options.
          }
        }
        content.scrollTop = anchor;
      }
    }
  }, [updateAnchorCache]);

  const collapseToDetailsAnchor = useCallback(() => {
    if (transitionGuard.current || isCollapsing || isExpanding) return;
    transitionGuard.current = true;
    window.setTimeout(() => { transitionGuard.current = false; }, MOBILE_COLLAPSE_TRANSITION_MS);
    clearCollapseTransition();
    clearExpandTransition();
    setIsExpanding(false);
    setIsCollapsing(true);
    focusDialogOutsideSummary();
    setIsCollapsed(true);
    
    snapContentToDetailsAnchor('smooth');

    collapseTransitionTimeout.current = window.setTimeout(() => {
      setIsCollapsing(false);
      collapseTransitionTimeout.current = null;
      snapContentToDetailsAnchor('auto');
    }, MOBILE_COLLAPSE_TRANSITION_MS);
  }, [clearCollapseTransition, clearExpandTransition, focusDialogOutsideSummary, snapContentToDetailsAnchor, isCollapsing, isExpanding]);

  const expandToFirstAnchor = useCallback(() => {
    if (transitionGuard.current || isCollapsing || isExpanding) return;
    transitionGuard.current = true;
    window.setTimeout(() => { transitionGuard.current = false; }, MOBILE_COLLAPSE_TRANSITION_MS);
    clearCollapseTransition();
    clearExpandTransition();
    setIsExpanding(true);
    setIsCollapsed(false);

    if (contentRef.current) {
      if (typeof contentRef.current.scrollTo === 'function') {
        try {
          contentRef.current.scrollTo({ top: 0, behavior: 'smooth' });
        } catch {
          contentRef.current.scrollTop = 0;
        }
      } else {
        contentRef.current.scrollTop = 0;
      }
    }

    expandTransitionTimeout.current = window.setTimeout(() => {
      setIsExpanding(false);
      expandTransitionTimeout.current = null;
      if (contentRef.current) {
        contentRef.current.scrollTop = 0;
      }
    }, MOBILE_COLLAPSE_TRANSITION_MS);
  }, [clearCollapseTransition, clearExpandTransition, isCollapsing, isExpanding]);

  const getMobileCollapseThreshold = useCallback(() => {
    const summary = summaryRef.current;
    const content = contentRef.current;
    if (!summary || !content) return 15;
    const S = summary.offsetHeight;
    const V = content.clientHeight;
    const contentPaddingTop = Number.parseFloat(getComputedStyle(content).paddingTop) || 0;
    return Math.max(15, S + contentPaddingTop - V);
  }, []);

  const hasReachedDetailsAnchor = useCallback(
    (scrollTop: number) => {
      const threshold = getMobileCollapseThreshold();
      return scrollTop >= threshold - 4;
    },
    [getMobileCollapseThreshold],
  );

  const moveExpandedAnchor = useCallback(
    (deltaY: number) => {
      const content = contentRef.current;
      if (!content || deltaY <= 0 || isCollapsing || isExpanding) return false;
      const anchor = getMobileSummaryAnchor();
      if (anchor <= 0) return false;

      content.scrollTop = Math.min(anchor, content.scrollTop + deltaY);
      if (hasReachedDetailsAnchor(content.scrollTop)) {
        collapseToDetailsAnchor();
      }
      return true;
    },
    [collapseToDetailsAnchor, getMobileSummaryAnchor, hasReachedDetailsAnchor, isCollapsing, isExpanding],
  );

  const handleMobileTouchStart = useCallback((e: TouchEvent | React.TouchEvent) => {
    if (!isMobileModalViewport()) return;
    touchStartX.current = e.touches[0].clientX;
    touchStartY.current = e.touches[0].clientY;
    gestureType.current = 'none';
    setIsDraggingCard(false);
  }, []);

  const handleMobileTouchMove = useCallback((e: TouchEvent | React.TouchEvent) => {
    if (!isMobileModalViewport()) return;
    if (isCollapsing || isExpanding) {
      if (e.cancelable) {
        e.preventDefault();
      }
      return;
    }

    const touchX = e.touches[0].clientX;
    const touchY = e.touches[0].clientY;
    const diffX = touchX - touchStartX.current;
    const diffY = touchY - touchStartY.current;

    if (gestureType.current === 'none') {
      const absX = Math.abs(diffX);
      const absY = Math.abs(diffY);
      if (absX > 10 || absY > 10) {
        if (absX > absY) {
          gestureType.current = 'horizontal';
          setIsDraggingCard(true);
        } else {
          gestureType.current = 'vertical';
        }
      }
    }

    if (gestureType.current === 'horizontal') {
      setDragX(diffX);
      if (diffX < 0) {
        setLastSwipeDirection('left');
      } else if (diffX > 0) {
        setLastSwipeDirection('right');
      }
      if (e.cancelable) {
        e.preventDefault();
      }
      return;
    }

    if (gestureType.current === 'vertical') {
      const diffYScroll = touchStartY.current - touchY;

      if (!isCollapsed && diffYScroll > 0 && moveExpandedAnchor(diffYScroll)) {
        if (e.cancelable) {
          e.preventDefault();
        }
        touchStartY.current = touchY;
      } else if (isCollapsed && diffYScroll < -15) {
        if (contentRef.current && contentRef.current.scrollTop <= MOBILE_EXPAND_SCROLL_TOLERANCE) {
          expandToFirstAnchor();
        }
      }
    }
  }, [expandToFirstAnchor, isCollapsed, moveExpandedAnchor, isCollapsing, isExpanding]);

  const handleMobileTouchEnd = useCallback((_e: TouchEvent | React.TouchEvent) => {
    const wasHorizontal = gestureType.current === 'horizontal';
    setIsDraggingCard(false);
    gestureType.current = 'none';

    if (!isMobileModalViewport() || isCollapsing || isExpanding) {
      setDragX(0);
      setLastSwipeDirection(null);
      return;
    }

    if (wasHorizontal) {
      const threshold = 120;
      if (dragX < -threshold) {
        handleNextSwipe();
      } else if (dragX > threshold) {
        handlePrevSwipe();
      } else {
        setAnimState('is-resetting');
        setDragX(0);
        setTimeout(() => {
          setAnimState('is-idle');
          setLastSwipeDirection(null);
        }, 200);
      }
    } else {
      setDragX(0);
      setLastSwipeDirection(null);
    }
  }, [dragX, isCollapsing, isExpanding, handleNextSwipe, handlePrevSwipe]);

  const handleMobileWheel = useCallback((e: WheelEvent | React.WheelEvent) => {
    if (!isMobileModalViewport()) return;
    if (isCollapsing || isExpanding) {
      if (e.cancelable) {
        e.preventDefault();
      }
      return;
    }

    if (!isCollapsed && e.deltaY > 0 && moveExpandedAnchor(e.deltaY)) {
      if (e.cancelable) {
        e.preventDefault();
      }
    } else if (isCollapsed && e.deltaY < 0) {
      if (contentRef.current && contentRef.current.scrollTop <= MOBILE_EXPAND_SCROLL_TOLERANCE) {
        expandToFirstAnchor();
      }
    }
  }, [expandToFirstAnchor, isCollapsed, moveExpandedAnchor, isCollapsing, isExpanding]);

  const handleMobileScroll = useCallback((e: React.UIEvent<HTMLDivElement>) => {
    if (!isMobileModalViewport() || isCollapsing || isExpanding) return;
    const scrollTop = e.currentTarget.scrollTop;
    if (!isCollapsed && hasReachedDetailsAnchor(scrollTop)) {
      collapseToDetailsAnchor();
    } else if (isCollapsed && scrollTop <= MOBILE_EXPAND_SCROLL_TOLERANCE) {
      expandToFirstAnchor();
    }
  }, [collapseToDetailsAnchor, expandToFirstAnchor, hasReachedDetailsAnchor, isCollapsed, isCollapsing, isExpanding]);

  useEffect(() => {
    if (!isMobileModalViewport()) return;

    if (isCollapsing) {
      focusDialogOutsideSummary();
      updateAnchorCache();
      
      const frame = requestAnimationFrame(() => {
        snapContentToDetailsAnchor('smooth');
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [isCollapsing, snapContentToDetailsAnchor, focusDialogOutsideSummary, updateAnchorCache]);

  useEffect(() => {
    if (!isMobileModalViewport()) return;

    if (isExpanding) {
      const frame = requestAnimationFrame(() => {
        if (contentRef.current) {
          try {
            contentRef.current.scrollTo({ top: 0, behavior: 'smooth' });
          } catch {
            contentRef.current.scrollTop = 0;
          }
        }
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [isExpanding]);

  // Lock scroll inputs (touchmove, wheel) on the modal container during collapse/expand transitions
  // Manually register touch and wheel events as non-passive listeners to allow preventDefault()
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    // Cast handlers since we support both native and React event types
    const onTouchStart = handleMobileTouchStart as (e: TouchEvent) => void;
    const onTouchMove = handleMobileTouchMove as (e: TouchEvent) => void;
    const onTouchEnd = handleMobileTouchEnd as (e: TouchEvent) => void;
    const onWheel = handleMobileWheel as (e: WheelEvent) => void;

    dialog.addEventListener('touchstart', onTouchStart, { passive: false });
    dialog.addEventListener('touchmove', onTouchMove, { passive: false });
    dialog.addEventListener('touchend', onTouchEnd, { passive: false });
    dialog.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      dialog.removeEventListener('touchstart', onTouchStart);
      dialog.removeEventListener('touchmove', onTouchMove);
      dialog.removeEventListener('touchend', onTouchEnd);
      dialog.removeEventListener('wheel', onWheel);
    };
  }, [handleMobileTouchStart, handleMobileTouchMove, handleMobileTouchEnd, handleMobileWheel]);

  useEffect(() => {
    return () => {
      clearCollapseTransition();
      clearExpandTransition();
    };
  }, [clearCollapseTransition, clearExpandTransition]);

  // Preview overlay states
  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  const [isZoomed, setIsZoomed] = useState(false);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);

  const previewTriggerRef = useRef<HTMLButtonElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewCloseButtonRef = useRef<HTMLButtonElement>(null);

  const dragStart = useRef({ x: 0, y: 0 });
  const mouseDownPos = useRef({ x: 0, y: 0 });
  const touchStartPos = useRef({ x: 0, y: 0 });

  const isPreviewOpenRef = useRef(isPreviewOpen);
  const isFirstRender = useRef(true);

  if (characterStateKey !== previousCharacterStateKey) {
    setPreviousCharacterStateKey(characterStateKey);
    setImageFailed(false);
    setMediaAspect(DEFAULT_MODAL_MEDIA_ASPECT);
    setImageAspect(DEFAULT_MODAL_MEDIA_ASPECT);
    setIsPreviewOpen(false);
    setIsZoomed(false);
    setPan({ x: 0, y: 0 });
    setIsCollapsed(false);
    setIsExpanding(false);
    setIsCollapsing(false);
    setSelectedShareFragment(null);
    setIsShareDialogOpen(false);
    setIsActionDrawerOpen(false);
  }

  // Keyboard navigation listener
  useEffect(() => {
    function handleKeyboardNav(event: KeyboardEvent) {
      if (isPreviewOpen) return;
      if (event.key === 'ArrowLeft') {
        event.preventDefault();
        handlePrev();
      } else if (event.key === 'ArrowRight') {
        event.preventDefault();
        handleNext();
      }
    }
    document.addEventListener('keydown', handleKeyboardNav);
    return () => document.removeEventListener('keydown', handleKeyboardNav);
  }, [handlePrev, handleNext, isPreviewOpen]);

  // Card entry transition driver
  useEffect(() => {
    if (animState === 'is-enter-right' || animState === 'is-enter-left' || animState === 'is-enter-swipe') {
      const raf = requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          setAnimState('is-idle');
        });
      });
      return () => cancelAnimationFrame(raf);
    }
  }, [character.id, animState]);

  useEffect(() => {
    isPreviewOpenRef.current = isPreviewOpen;
  }, [isPreviewOpen]);


  useEffect(() => {
    isFirstRender.current = true; // reset first render when navigating characters
    clearCollapseTransition();
    clearExpandTransition();
    // Scroll content to top when navigating to a new character
    contentRef.current?.scrollTo(0, 0);
  }, [characterStateKey, clearCollapseTransition, clearExpandTransition]);

  useEffect(() => {
    if (imgRef.current?.complete && imgRef.current.naturalWidth > 0) {
      setMediaAspect(clampModalMediaAspect(imgRef.current.naturalWidth, imgRef.current.naturalHeight));
      setImageAspect(getModalImageAspect(imgRef.current.naturalWidth, imgRef.current.naturalHeight));
    }
  }, [image]);

  useEffect(() => {
    priorFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const scrollY = window.scrollY;
    const previousBodyStyle = {
      overflow: document.body.style.overflow,
      position: document.body.style.position,
      top: document.body.style.top,
      width: document.body.style.width,
    };
    closeButtonRef.current?.focus();
    document.body.style.overflow = 'hidden';
    document.body.style.position = 'fixed';
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = '100%';

    function focusableElements() {
      if (isPreviewOpenRef.current) {
        return Array.from(previewRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []).filter((element) => element.tabIndex >= 0);
      }
      return Array.from(dialogRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR) ?? []).filter((element) => element.tabIndex >= 0);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault();
        if (isPreviewOpenRef.current) {
          setIsPreviewOpen(false);
          setIsZoomed(false);
          setPan({ x: 0, y: 0 });
        } else {
          onClose();
        }
        return;
      }

      if (event.key !== 'Tab') return;

      const focusable = focusableElements();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;

      const activeEl = document.activeElement;
      const container = isPreviewOpenRef.current ? previewRef.current : dialogRef.current;

      if (event.shiftKey && (activeEl === first || !container?.contains(activeEl))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && activeEl === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = previousBodyStyle.overflow;
      document.body.style.position = previousBodyStyle.position;
      document.body.style.top = previousBodyStyle.top;
      document.body.style.width = previousBodyStyle.width;
      if (scrollY > 0) window.scrollTo(0, scrollY);
      priorFocusRef.current?.focus();
    };
  }, [onClose]);

  // Focus management when preview opens/closes
  useEffect(() => {
    if (isFirstRender.current) {
      isFirstRender.current = false;
      return;
    }
    if (isPreviewOpen) {
      previewCloseButtonRef.current?.focus();
    } else {
      previewTriggerRef.current?.focus();
    }
  }, [isPreviewOpen]);

  function handleImageLoad(event: SyntheticEvent<HTMLImageElement>) {
    const { naturalWidth, naturalHeight } = event.currentTarget;
    setMediaAspect(clampModalMediaAspect(naturalWidth, naturalHeight));
    setImageAspect(getModalImageAspect(naturalWidth, naturalHeight));
  }

  function handleImageError() {
    setImageFailed(true);
    setMediaAspect(DEFAULT_MODAL_MEDIA_ASPECT);
    setImageAspect(DEFAULT_MODAL_MEDIA_ASPECT);
  }

  const handleMouseDown = useCallback((e: React.MouseEvent) => {
    mouseDownPos.current = { x: e.clientX, y: e.clientY };
    if (!isZoomed) return;
    e.preventDefault();
    setIsDragging(true);
    dragStart.current = { x: e.clientX - pan.x, y: e.clientY - pan.y };
  }, [isZoomed, pan.x, pan.y]);

  const handleMouseMove = useCallback((e: React.MouseEvent) => {
    if (!isDragging) return;
    const newX = e.clientX - dragStart.current.x;
    const newY = e.clientY - dragStart.current.y;
    setPan({ x: newX, y: newY });
  }, [isDragging]);

  const handleMouseUp = useCallback((e: React.MouseEvent) => {
    setIsDragging(false);
    const dx = e.clientX - mouseDownPos.current.x;
    const dy = e.clientY - mouseDownPos.current.y;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < 5) {
      if (isZoomed) {
        setIsZoomed(false);
        setPan({ x: 0, y: 0 });
      } else {
        setIsZoomed(true);
      }
    }
  }, [isZoomed]);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    const touch = e.touches[0];
    touchStartPos.current = { x: touch.clientX, y: touch.clientY };
    if (!isZoomed) return;
    setIsDragging(true);
    dragStart.current = { x: touch.clientX - pan.x, y: touch.clientY - pan.y };
  }, [isZoomed, pan.x, pan.y]);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    if (!isDragging) return;
    const touch = e.touches[0];
    const newX = touch.clientX - dragStart.current.x;
    const newY = touch.clientY - dragStart.current.y;
    setPan({ x: newX, y: newY });
  }, [isDragging]);

  const handleTouchEnd = useCallback((e: React.TouchEvent) => {
    e.preventDefault();
    setIsDragging(false);
    if (e.changedTouches.length > 0) {
      const touch = e.changedTouches[0];
      const dx = touch.clientX - touchStartPos.current.x;
      const dy = touch.clientY - touchStartPos.current.y;
      const dist = Math.sqrt(dx * dx + dy * dy);
      if (dist < 5) {
        if (isZoomed) {
          setIsZoomed(false);
          setPan({ x: 0, y: 0 });
        } else {
          setIsZoomed(true);
        }
      }
    }
  }, [isZoomed]);

  const closePreview = useCallback(() => {
    setIsPreviewOpen(false);
    setIsZoomed(false);
    setPan({ x: 0, y: 0 });
  }, []);

  const isTouchDevice = useMemo(() => {
    if (typeof window === 'undefined') return false;
    return 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  }, []);

  const tipText = useMemo(() => {
    if (isTouchDevice) {
      return isZoomed ? '单指拖拽可移动图片，轻触图片缩小' : '轻触图片放大，轻触背景关闭';
    }
    return isZoomed ? '拖拽可移动图片，点击图片缩小' : '点击图片放大，点击背景关闭';
  }, [isTouchDevice, isZoomed]);

  const mediaStyle: ModalMediaStyle = {
    '--modal-media-aspect': formatModalMediaAspect(mediaAspect),
    '--modal-image-aspect': formatModalMediaAspect(imageAspect),
    '--modal-image-height-ratio': formatModalMediaAspect(1 / imageAspect),
  };

  function renderModalTitle(char: CharacterRecord, showVersionSelect: boolean) {
    const genderSymbols: Record<string, string> = { 男: '♂', 女: '♀', 未知: '?' };
    return (
      <div className="c-character-modal__title-row">
        <h2>{char.name}</h2>
        <span className="c-character-card__gender-symbol" aria-label={`性别：${char.gender}`} title={`性别：${char.gender}`}>
          {genderSymbols[char.gender] ?? '?'}
        </span>
        {showVersionSelect && (
          <ModalVersionSelect
            version={version}
            onVersionChange={(nextVersion) => onVersionChange(nextVersion, char.name)}
          />
        )}
      </div>
    );
  }

  const renderCard = (char: CharacterRecord, isBg: boolean) => {
    const isFav = favoriteNames.has(char.name);
    const charImage = characterImageFor(char, version);

    const currentDialogRef = isBg ? undefined : dialogRef;
    const currentContentRef = isBg ? undefined : contentRef;
    const currentSummaryRef = isBg ? undefined : summaryRef;
    const currentCloseBtnRef = isBg ? undefined : closeButtonRef;
    const currentImgRef = isBg ? undefined : imgRef;
    const currentPreviewTriggerRef = isBg ? undefined : previewTriggerRef;
    const activeShareLanding = !isBg && shareLanding?.name === char.name ? shareLanding : undefined;
    const sharedFragment = activeShareLanding?.fragment?.trim();
    const sharedMessage = activeShareLanding ? getShareMessageDisplayText(activeShareLanding.message) : undefined;
    const shareFragment = !isBg ? selectedShareFragment?.trim() : undefined;
    const isFragmentShare = Boolean(shareFragment);
    const mobileActionMenu = !isBg ? (
      <div className="c-character-modal__mobile-action-menu">
        <div
          id="c-character-modal__action-drawer"
          className="c-character-modal__action-drawer"
          data-open={isActionDrawerOpen ? 'true' : 'false'}
          aria-hidden={!isActionDrawerOpen}
          inert={!isActionDrawerOpen ? true : undefined}
        >
          <ShareButton
            characterName={char.name}
            fragment={shareFragment}
            version={version}
            triggerLabel={isFragmentShare ? '分享选中设定片段' : '分享'}
            triggerClassName={`c-icon-button c-character-modal__control-btn${isFragmentShare ? ' is-share-fragment-active' : ''}`}
            dialogTitle={isFragmentShare ? `分享 ${char.name} 的设定片段` : undefined}
            preserveSelection={isFragmentShare}
            onOpenChange={handleShareDialogOpenChange}
          />
          <FavoriteButton
            characterName={char.name}
            favorite={isFav}
            onToggleFavorite={onToggleFavorite}
            className="c-character-modal__control-btn"
          />
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={`c-icon-button c-character-modal__control-btn c-character-modal__action-drawer-trigger${isActionDrawerOpen ? ' is-open' : ''}`}
          aria-label={isActionDrawerOpen ? '关闭操作菜单' : '更多操作'}
          aria-expanded={isActionDrawerOpen}
          aria-controls="c-character-modal__action-drawer"
          onClick={(event) => {
            event.stopPropagation();
            setIsActionDrawerOpen((open) => !open);
          }}
        >
          <EllipsisVertical aria-hidden="true" className="size-5 c-character-modal__action-drawer-icon c-character-modal__action-drawer-icon--more" />
          <X aria-hidden="true" className="size-5 c-character-modal__action-drawer-icon c-character-modal__action-drawer-icon--close" />
        </Button>
      </div>
    ) : null;

    return (
      <section
        ref={currentDialogRef}
        className={[
          'c-character-modal',
          isBg ? 'c-character-modal--bg' : 'c-character-modal--fg',
          isCollapsed && 'is-collapsed',
          isExpanding && 'is-expanding',
          !isBg && animState !== 'is-resetting' && animState !== 'is-exit-left-swipe' && animState !== 'is-exit-right-swipe' && animState,
        ].filter(Boolean).join(' ')}
        style={{
          ...mediaStyle,
          ...(isBg ? bgStyle : fgStyle)
        } as CSSProperties}
        role="dialog"
        aria-modal="true"
        aria-label={char.name}
        tabIndex={isBg ? -1 : 0}
        onMouseDown={isBg ? undefined : handleCardMouseDown}
        /* Touch and wheel event handlers are registered manually in a useEffect as non-passive listeners to allow preventDefault() */
      >
        {!isBg && (
          <div className="c-character-modal__absolute-controls">
            <ShareButton
              characterName={char.name}
              fragment={shareFragment}
              version={version}
              triggerLabel={isFragmentShare ? '分享选中设定片段' : '分享'}
              triggerClassName={`c-icon-button c-character-modal__control-btn c-desktop-only${isFragmentShare ? ' is-share-fragment-active' : ''}`}
              dialogTitle={isFragmentShare ? `分享 ${char.name} 的设定片段` : undefined}
              preserveSelection={isFragmentShare}
              onOpenChange={handleShareDialogOpenChange}
            />
            <FavoriteButton
              characterName={char.name}
              favorite={isFav}
              onToggleFavorite={onToggleFavorite}
              className="c-character-modal__control-btn c-desktop-only"
            />
            <Button ref={currentCloseBtnRef} type="button" variant="ghost" size="icon" className="c-icon-button c-character-modal__control-btn c-character-modal__close-btn" aria-label="关闭详情" onClick={onClose}>
              <X aria-hidden="true" className="size-5" />
            </Button>
          </div>
        )}

        {!isBg && (
          <button
            type="button"
            className="c-modal-wrapper__mobile-nav-overlay-btn c-modal-wrapper__mobile-nav-overlay-btn--prev"
            onClick={handlePrev}
            disabled={!filteredCharacters || filteredCharacters.length <= 1}
            aria-label="上一个角色"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}

        {!isBg && (
          <button
            type="button"
            className="c-modal-wrapper__mobile-nav-overlay-btn c-modal-wrapper__mobile-nav-overlay-btn--next"
            onClick={handleNext}
            disabled={!filteredCharacters || filteredCharacters.length <= 1}
            aria-label="下一个角色"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        )}

        {canGoBack && !isBg && (
          <Button type="button" variant="ghost" size="icon" className="c-icon-button c-character-modal__control-btn c-character-modal__back-btn" aria-label="返回上一角色" onClick={goBack}>
            <ArrowLeft aria-hidden="true" className="size-5" />
          </Button>
        )}

        <div className="c-character-modal__media" style={mediaStyle}>
          {charImage && !imageFailed ? (
            isBg ? (
              <div className="c-character-modal__media-preview-trigger">
                <div className="c-character-modal__media-blur-bg" style={{ backgroundImage: `url(${charImage})` }} />
                <img src={charImage} alt={char.name} />
              </div>
            ) : (
              <button
                ref={currentPreviewTriggerRef}
                type="button"
                className="c-character-modal__media-preview-trigger"
                aria-label={`预览 ${char.name} 大图`}
                onClick={() => setIsPreviewOpen(true)}
              >
                <div className="c-character-modal__media-blur-bg" style={{ backgroundImage: `url(${charImage})` }} />
                <img ref={currentImgRef} src={charImage} alt={char.name} onLoad={handleImageLoad} onError={handleImageError} />
              </button>
            )
          ) : (
            <div className="c-text-avatar c-text-avatar--large">{char.name.slice(0, 2)}</div>
          )}
        </div>
        <div
          ref={currentContentRef}
          className={[
            'c-character-modal__content',
            (isCollapsing || isExpanding) && 'is-transitioning',
          ].filter(Boolean).join(' ')}
          onScroll={isBg ? undefined : handleMobileScroll}
        >
          {mobileActionMenu}
          <div ref={currentSummaryRef} className="c-character-modal__summary">
              <div className="c-character-modal__header">
                <div className="c-character-modal__title-stack">
                  {renderModalTitle(char, !isBg)}
                </div>
              </div>
            <InfoGrid key={char.name} character={char} />
          </div>
          <MarkdownSection
            value={char.rawText}
            characterNames={allMatchableNames}
            excludeNames={currentExcludeNames}
            onNavigate={navigateTo}
            onFragmentSelectionChange={isBg ? undefined : setSelectedShareFragment}
            isFragmentShareOpen={!isBg && isShareDialogOpen}
            sharedFragment={sharedFragment}
            sharedMessage={sharedMessage}
          />
        </div>
      </section>
    );
  };

  return (
    <div className="l-modal-backdrop" role="presentation" onMouseDown={onClose}>
      <div className="l-modal-wrapper" onMouseDown={(event) => event.stopPropagation()}>
        {/* Desktop Prev Button */}
        <button
          type="button"
          className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--prev"
          onClick={handlePrev}
          disabled={!filteredCharacters || filteredCharacters.length <= 1}
          aria-label="上一个角色"
        >
          <ChevronLeft className="w-6 h-6" />
        </button>

        {/* Render Background Card (Incoming character) */}
        {incomingCharacter && renderCard(incomingCharacter, true)}

        {/* Render Foreground Card (Active character) */}
        {renderCard(character, false)}

        {/* Desktop Next Button */}
        <button
          type="button"
          className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--next"
          onClick={handleNext}
          disabled={!filteredCharacters || filteredCharacters.length <= 1}
          aria-label="下一个角色"
        >
          <ChevronRight className="w-6 h-6" />
        </button>
      </div>

      {/* Mobile Scroll Cue Arrow */}
      {!isCollapsed && (
        <div
          className="c-character-modal__mobile-scroll-arrow-container"
          role="button"
          tabIndex={0}
          aria-label="展开详情"
          onMouseDown={(e) => e.stopPropagation()}
          onTouchStart={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            collapseToDetailsAnchor();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault();
              e.stopPropagation();
              collapseToDetailsAnchor();
            }
          }}
        >
          <ChevronUp className="c-character-modal__mobile-scroll-arrow" />
        </div>
      )}

      {/* Fullscreen Image Preview Overlay */}
      {isPreviewOpen && (
        <div
          ref={previewRef}
          className="c-image-preview-overlay"
          role="dialog"
          aria-modal="true"
          aria-label={`${character.name} 图片预览`}
          onMouseDown={(e) => {
            e.stopPropagation();
            if (e.target === e.currentTarget) {
              closePreview();
            }
          }}
        >
          <Button
            ref={previewCloseButtonRef}
            type="button"
            variant="ghost"
            size="icon"
            className="c-icon-button c-image-preview-overlay__close-btn"
            aria-label="关闭预览"
            onClick={closePreview}
          >
            <X aria-hidden="true" className="size-5" />
          </Button>

          <div
            className="c-image-preview-overlay__image-container"
            onMouseDown={(e) => {
              e.stopPropagation();
              if (e.target === e.currentTarget) {
                closePreview();
              }
            }}
          >
            <img
              src={image}
              alt={character.name}
              className={`c-image-preview-overlay__img ${isZoomed ? 'is-zoomed' : ''} ${isDragging ? 'is-dragging' : ''}`}
              style={{
                transform: isZoomed ? `translate(${pan.x}px, ${pan.y}px) scale(2)` : undefined,
              }}
              onMouseDown={handleMouseDown}
              onMouseMove={handleMouseMove}
              onMouseUp={handleMouseUp}
              onTouchStart={handleTouchStart}
              onTouchMove={handleTouchMove}
              onTouchEnd={handleTouchEnd}
              draggable={false}
            />
          </div>

          <div className="c-image-preview-overlay__tip">
            {tipText}
          </div>
        </div>
      )}
      
      {/* Hidden image preloaders to cache next/prev character cards */}
      <div style={{ display: 'none', width: 0, height: 0, overflow: 'hidden' }} aria-hidden="true">
        {nextImage && <img src={nextImage} alt="" />}
        {prevImage && <img src={prevImage} alt="" />}
      </div>
    </div>
  );
}

function InfoGrid({ character }: { character: CharacterRecord }) {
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

interface MarkdownSectionProps {
  value: string;
  characterNames: string[];
  excludeNames: ReadonlySet<string>;
  onNavigate: (name: string) => void;
  onFragmentSelectionChange?: (fragment: string | null) => void;
  isFragmentShareOpen?: boolean;
  sharedFragment?: string;
  sharedMessage?: string;
}

function SharedFragmentHighlight({
  children,
  message,
  withCommentButton,
}: {
  children: ReactNode;
  message?: string;
  withCommentButton: boolean;
}) {
  const [isMessageOpen, setIsMessageOpen] = useState(false);
  const [popoverStyle, setPopoverStyle] = useState<CSSProperties | undefined>();
  const [popoverPlacement, setPopoverPlacement] = useState<'top' | 'bottom'>('top');
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popoverRef = useRef<HTMLSpanElement>(null);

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
 */
function normalizeMarkdown(text: string): string {
  let normalized = text.replace(/^[ \t]+/gm, '');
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

function MarkdownSection({
  value,
  characterNames,
  excludeNames,
  onNavigate,
  onFragmentSelectionChange,
  isFragmentShareOpen = false,
  sharedFragment,
  sharedMessage,
}: MarkdownSectionProps) {
  const sectionRef = useRef<HTMLElement>(null);
  const normalized = useMemo(() => normalizeMarkdown(value), [value]);
  const namePattern = useMemo(() => buildNamePattern(characterNames), [characterNames]);
  const shareHighlightCandidates = useMemo(() => normalizeShareHighlightCandidates(sharedFragment), [sharedFragment]);
  const remarkPlugins = useMemo(() => {
    const plugins: PluggableList = [remarkBreaks];
    if (shareHighlightCandidates.length > 0) {
      plugins.push(remarkShareHighlight(shareHighlightCandidates));
    }
    if (namePattern) {
      plugins.push(remarkCharacterLinks(namePattern, excludeNames));
    }
    return plugins;
  }, [namePattern, excludeNames, shareHighlightCandidates]);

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
              withCommentButton={href === `${SHARE_HIGHLIGHT_PROTOCOL}comment`}
            >
              {children}
            </SharedFragmentHighlight>
          );
        }
        if (href?.startsWith(CHARACTER_LINK_PROTOCOL)) {
          const name = decodeURIComponent(href.slice(CHARACTER_LINK_PROTOCOL.length));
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
        return <a href={href}>{children}</a>;
      },
    }),
    [onNavigate, sharedMessage],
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
