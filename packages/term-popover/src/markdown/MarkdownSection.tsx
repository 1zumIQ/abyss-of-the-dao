'use client';

import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type { Locale } from '@daoyuan/i18n/core';
import { markdownMessages } from './messages';
import { type ClipboardEvent, type ComponentPropsWithoutRef, type ComponentType, type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  defaultMarkdownUrlTransform,
  type MarkdownComponents,
} from '@daoyuan/ui/markdown';
import { TemplateMarkdown } from '@daoyuan/ui/template-markdown';
import remarkBreaks from 'remark-breaks';
import type { PluggableList } from 'unified';
import {
  SHARE_HIGHLIGHT_PROTOCOL,
  TERM_LINK_PROTOCOL,
  isGeneratedLinkUrl,
  normalizeSelectedFragment,
  normalizeShareHighlightCandidates,
  remarkResolvedTermLinks,
  remarkSearchHighlights,
  remarkShareHighlight,
  type MarkdownTermCandidate,
  type MarkdownTermLink,
} from './markdown-term-links';
import {
  copyMarkdownSelectionToClipboard,
  createMarkdownSelectionCopyState,
} from './markdown-selection-copy';
import {
  createTermPopoverOwner,
  navigateDocumentHref,
  type DaoTermPopoverElement,
  type TermPopoverOwner,
} from '@daoyuan/term-popover/element';
import { useOptionalModalFrameOverlayRegistrar } from '@daoyuan/modal/frame/overlay';
import { isMobileModalViewport } from '@daoyuan/modal/vertical-cover';
import { resolveTermCandidates, type TermResolution } from '@daoyuan/content/terms/domain';
import { prepareTemplateMarkdown } from '@daoyuan/content/template-markdown';
import { prepareCatalogMarkdown } from '@daoyuan/content/terms/markdown-text';
import { markdownTermMatching } from './markdown-term-matching';

export type MarkdownLinkComponentProps = Omit<ComponentPropsWithoutRef<'a'>, 'href'> & {
  href: string;
};

type SharedFragmentHighlightProps = {
  children: ReactNode;
  message?: string;
  dismissSignal?: number;
  withCommentButton: boolean;
};

export interface MarkdownSectionProps {
  sourceKind?: keyof typeof bodyFormats;
  value: string;
  excludeNames: ReadonlySet<string> | readonly string[];
  onNavigateCharacterLink?: (link: MarkdownTermLink, term: string) => void;
  onNavigateLoreLink?: (link: MarkdownTermLink, term: string) => void;
  onIntentPrefetchCharacterLink?: (link: MarkdownTermLink, term: string) => void;
  onIntentPrefetchLoreLink?: (link: MarkdownTermLink, term: string) => void;
  characterLinks?: readonly MarkdownTermLink[];
  loreLinks?: readonly MarkdownTermLink[];
  excludeLoreTerms?: readonly string[];
  onFragmentSelectionChange?: (fragment: string | null) => void;
  isFragmentShareOpen?: boolean;
  sharedMessageDismissSignal?: number;
  sharedFragment?: string;
  sharedMessage?: string;
  searchQuery?: string;
  /** Fallback navigation for term-popover actions; inline links use LinkComponent. */
  termLinkNavigation?: 'client' | 'document';
  /**
   * Follows a term-popover action's page link under `document` navigation;
   * a host with an App Router passes a client navigation. Defaults to a
   * document load.
   */
  navigateTermHref?: (href: string) => void;
  SharedFragmentHighlightComponent?: ComponentType<SharedFragmentHighlightProps>;
  LinkComponent?: ComponentType<MarkdownLinkComponentProps>;
}

// A stable default: a fresh `[]` per render would rebuild the term matcher on every render.
const NO_EXCLUDED_LORE_TERMS: readonly string[] = [];

function DocumentLink({ children, ...props }: MarkdownLinkComponentProps) {
  return <a {...props}>{children}</a>;
}

const bodyFormats = {
  builtin: { prepareSource: prepareCatalogMarkdown, skipHtml: false, remarkPlugins: [remarkBreaks] },
  workshop: { prepareSource: prepareTemplateMarkdown, remarkPlugins: [] },
};

type MarkdownAnchorProps = ComponentPropsWithoutRef<'a'> & {
  node?: unknown;
};
type MarkdownAnchorIntentHandlers = Pick<MarkdownAnchorProps, 'onFocus' | 'onMouseEnter' | 'onTouchStart'>;

function markdownUrlTransform(url: string): string {
  return isGeneratedLinkUrl(url) ? url : defaultMarkdownUrlTransform(url);
}

function intentPrefetchHandlers(
  anchorProps: MarkdownAnchorIntentHandlers,
  onIntentPrefetch: (() => void) | undefined,
): MarkdownAnchorIntentHandlers {
  if (!onIntentPrefetch) return {};

  return {
    onFocus: (event) => {
      onIntentPrefetch();
      anchorProps.onFocus?.(event);
    },
    onMouseEnter: (event) => {
      onIntentPrefetch();
      anchorProps.onMouseEnter?.(event);
    },
    onTouchStart: (event) => {
      onIntentPrefetch();
      anchorProps.onTouchStart?.(event);
    },
  };
}

function parseTermLinkHref(href: string): { id: string; term: string } | null {
  if (!href.startsWith(TERM_LINK_PROTOCOL)) return null;
  const value = href.slice(TERM_LINK_PROTOCOL.length);
  const queryStart = value.indexOf('?');
  const encodedId = queryStart === -1 ? value : value.slice(0, queryStart);
  const query = queryStart === -1 ? '' : value.slice(queryStart + 1);
  const params = new URLSearchParams(query);
  const term = params.get('term') ?? '';

  try {
    return {
      id: decodeURIComponent(encodedId),
      term,
    };
  } catch {
    return null;
  }
}

function termLinkClassName(candidate: MarkdownTermCandidate): string {
  return candidate.kind === 'character' ? 'c-character-link' : 'c-lore-link';
}

function canUseDesktopFragmentShare(): boolean {
  if (typeof window === 'undefined') return false;
  const hasFinePointer = window.matchMedia?.('(pointer: fine)').matches ?? true;
  return hasFinePointer && !isMobileModalViewport();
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

function useTermPopoverOwner(locale: Locale): TermPopoverOwner | null {
  const owner = useMemo(
    () => (typeof document !== 'undefined' ? createTermPopoverOwner(document) : null),
    [],
  );

  useEffect(() => (
    () => {
      owner?.remove();
    }
  ), [locale, owner]);

  return owner;
}

/**
 * The card mounts in a body portal, outside any parent ModalFrame. Register it
 * as the frame's overlay so Tab stays in the card and Escape closes only it.
 * Registration is imperative: re-rendering here would remount the term anchors
 * the card returns focus to.
 */
function useTermPopoverModalOverlay(owner: TermPopoverOwner | null) {
  const registerOverlay = useOptionalModalFrameOverlayRegistrar();
  const activeRef = useRef<{ popover: DaoTermPopoverElement; release(): void } | null>(null);
  useEffect(() => () => activeRef.current?.release(), []);

  return useMemo(() => ({
    onOpen(popover: DaoTermPopoverElement, anchor: HTMLElement) {
      activeRef.current?.release();
      activeRef.current = null;
      if (!registerOverlay || !owner) return;
      activeRef.current = {
        popover,
        release: registerOverlay({
          getElement: () => (popover.isConnected ? popover : null),
          onEscape: () => {
            owner.remove();
            anchor.focus({ preventScroll: true });
          },
        }),
      };
    },
    onClose(popover: DaoTermPopoverElement) {
      if (activeRef.current?.popover !== popover) return;
      activeRef.current.release();
      activeRef.current = null;
    },
  }), [owner, registerOverlay]);
}

export function MarkdownSection({
  sourceKind = 'builtin',
  value,
  excludeNames,
  onFragmentSelectionChange,
  isFragmentShareOpen = false,
  sharedMessageDismissSignal,
  sharedFragment,
  sharedMessage,
  searchQuery = '',
  characterLinks,
  loreLinks,
  excludeLoreTerms = NO_EXCLUDED_LORE_TERMS,
  onNavigateCharacterLink,
  onNavigateLoreLink,
  onIntentPrefetchCharacterLink,
  onIntentPrefetchLoreLink,
  termLinkNavigation = 'client',
  navigateTermHref = navigateDocumentHref,
  SharedFragmentHighlightComponent,
  LinkComponent = DocumentLink,
}: MarkdownSectionProps) {
  const { locale } = useLocale();
  const t = useTranslations(markdownMessages);
  const sectionRef = useRef<HTMLElement>(null);
  const termPopoverOwner = useTermPopoverOwner(locale);
  const termPopoverOverlay = useTermPopoverModalOverlay(termPopoverOwner);
  const markdownCopyState = useMemo(() => createMarkdownSelectionCopyState(), []);
  const {
    candidates: markdownTermCandidates,
    candidateById: markdownTermCandidateById,
    matcher: markdownTermMatcher,
  } = useMemo(() => markdownTermMatching({
    locale,
    characterLinks,
    loreLinks,
    excludeNames,
    excludeLoreTerms,
  }), [characterLinks, excludeLoreTerms, excludeNames, locale, loreLinks]);
  const shareHighlightCandidates = useMemo(() => normalizeShareHighlightCandidates(sharedFragment), [sharedFragment]);
  const remarkPlugins = useMemo(() => {
    const plugins: PluggableList = [...bodyFormats[sourceKind].remarkPlugins];
    if (shareHighlightCandidates.length > 0) {
      plugins.push(remarkShareHighlight(shareHighlightCandidates));
    }
    if (markdownTermMatcher) {
      plugins.push(remarkResolvedTermLinks(markdownTermMatcher));
    }
    if (searchQuery.trim()) {
      plugins.push(remarkSearchHighlights(searchQuery));
    }
    plugins.push(markdownCopyState.plugin);
    return plugins;
  }, [markdownCopyState, markdownTermMatcher, searchQuery, shareHighlightCandidates, sourceKind]);

  /** The host's own handling of a kind's links; without it, the link navigates by itself. */
  const navigateLink = useMemo(() => ({
    character: onNavigateCharacterLink,
    lore: onNavigateLoreLink,
  }), [onNavigateCharacterLink, onNavigateLoreLink]);

  const activateTermCandidate = useCallback((candidate: MarkdownTermCandidate, term: string) => {
    const navigate = navigateLink[candidate.kind];
    if (navigate) navigate(candidate.link, term);
    else if (termLinkNavigation === 'document') navigateTermHref(candidate.href);
  }, [navigateLink, navigateTermHref, termLinkNavigation]);

  const prefetchTermCandidate = useCallback((candidate: MarkdownTermCandidate, term: string) => {
    const prefetch = candidate.kind === 'character' ? onIntentPrefetchCharacterLink : onIntentPrefetchLoreLink;
    prefetch?.(candidate.link, term);
  }, [onIntentPrefetchCharacterLink, onIntentPrefetchLoreLink]);

  const openTermPopover = useCallback((
    anchor: HTMLElement,
    { primary, alternatives, candidates }: TermResolution<MarkdownTermCandidate>,
    term: string,
  ) => {
    const activeOwner = termPopoverOwner;
    if (!activeOwner) return;

    const popover = activeOwner.mount({
      anchor,
      actionLabel: t('openEntry'),
      locale,
      records: { primary, alternatives },
      onOpenRecord: (record) => {
        const selectedCandidate = candidates.find(({ id }) => id === record.id);
        if (!selectedCandidate) return;
        activateTermCandidate(selectedCandidate, term);
        activeOwner.remove();
      },
      onClose: termPopoverOverlay.onClose,
    });
    termPopoverOverlay.onOpen(popover, anchor);
  }, [
    activateTermCandidate,
    locale,
    t,
    termPopoverOverlay,
    termPopoverOwner,
  ]);

  const components = useMemo<MarkdownComponents>(
    () => ({
      a: ({ href, children, node: _node, ...anchorProps }: MarkdownAnchorProps) => {
        if (href?.startsWith(SHARE_HIGHLIGHT_PROTOCOL)) {
          if (!SharedFragmentHighlightComponent) return <>{children}</>;
          return (
            <SharedFragmentHighlightComponent
              message={sharedMessage}
              dismissSignal={sharedMessageDismissSignal}
              withCommentButton={href === `${SHARE_HIGHLIGHT_PROTOCOL}comment`}
            >
              {children}
            </SharedFragmentHighlightComponent>
          );
        }
        if (href?.startsWith(TERM_LINK_PROTOCOL)) {
          const parsed = parseTermLinkHref(href);
          const candidate = parsed ? markdownTermCandidateById.get(parsed.id) : undefined;
          if (!parsed || !candidate) {
            return <a {...anchorProps} href={href}>{children}</a>;
          }

          // Unique ids keep the matcher's merged candidates identical to a scan of the list.
          const resolution = markdownTermMatcher && markdownTermCandidateById.size === markdownTermCandidates.length
            ? markdownTermMatcher.resolveTerm(parsed.term)
            : resolveTermCandidates(parsed.term, markdownTermCandidates);
          const className = termLinkClassName(candidate);
          const intentHandlers = intentPrefetchHandlers(
            anchorProps,
            () => prefetchTermCandidate(candidate, parsed.term),
          );

          if (resolution && resolution.candidates.length > 1) {
            return (
              <a
                {...anchorProps}
                href={candidate.href}
                className={className}
                {...intentHandlers}
                onClick={(event) => {
                  event.preventDefault();
                  openTermPopover(event.currentTarget, resolution, parsed.term);
                }}
              >
                {children}
              </a>
            );
          }

          if (navigateLink[candidate.kind]) {
            return (
              <a
                {...anchorProps}
                href={candidate.href}
                className={className}
                {...intentHandlers}
                onClick={(event) => {
                  event.preventDefault();
                  activateTermCandidate(candidate, parsed.term);
                }}
              >
                {children}
              </a>
            );
          }
          return (
            <LinkComponent {...anchorProps} href={candidate.href} className={className}>
              {children}
            </LinkComponent>
          );
        }
        return <a {...anchorProps} href={href}>{children}</a>;
      },
    }),
    [
      SharedFragmentHighlightComponent,
      LinkComponent,
      activateTermCandidate,
      markdownTermCandidateById,
      markdownTermCandidates,
      markdownTermMatcher,
      navigateLink,
      openTermPopover,
      prefetchTermCandidate,
      sharedMessage,
      sharedMessageDismissSignal,
    ],
  );

  const selectionRead = useTimerSlot();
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

  const handleCopy = useCallback((event: ClipboardEvent<HTMLElement>) => {
    copyMarkdownSelectionToClipboard({
      event: event.nativeEvent,
      root: sectionRef.current,
      state: markdownCopyState,
    });
  }, [markdownCopyState]);

  useEffect(() => {
    if (!value) return;
    if (!onFragmentSelectionChange) return;
    if (isFragmentShareOpen) return;

    const handleSelectionChange = () => {
      selectionRead.arm(0, updateFragmentSelection);
    };

    document.addEventListener('selectionchange', handleSelectionChange);

    return () => {
      document.removeEventListener('selectionchange', handleSelectionChange);
    };
  }, [isFragmentShareOpen, onFragmentSelectionChange, selectionRead, updateFragmentSelection, value]);

  if (!value) return null;

  return (
    <section
      ref={sectionRef}
      className="c-character-modal__markdown-section"
      onCopy={handleCopy}
      onMouseUp={() => selectionRead.arm(0, updateFragmentSelection)}
      onKeyUp={updateFragmentSelection}
    >
      <TemplateMarkdown
        {...bodyFormats[sourceKind]}
        components={components}
        remarkPlugins={remarkPlugins}
        source={value}
        urlTransform={markdownUrlTransform}
      />
    </section>
  );
}
