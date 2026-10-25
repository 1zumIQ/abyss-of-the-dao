'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type { Locale } from '@daoyuan/i18n/core';
import { markdownMessages } from './messages';
import { type ClipboardEvent, type ComponentPropsWithoutRef, type ComponentType, type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react';
import {
  Markdown,
  defaultMarkdownUrlTransform,
  type MarkdownComponents,
} from '@daoyuan/ui/markdown';
import * as remarkBreaksModule from 'remark-breaks';
import type { Root } from 'mdast';
import type { Plugin, PluggableList } from 'unified';
import {
  CHARACTER_LINK_PROTOCOL,
  LORE_LINK_PROTOCOL,
  SHARE_HIGHLIGHT_PROTOCOL,
  TERM_LINK_PROTOCOL,
  buildMarkdownTermCandidates,
  linkMapFromTerms,
  normalizeMarkdown,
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
  type TermPopoverRecord,
  type TermPopoverOwner,
} from '@daoyuan/content/terms/popover';
import { useOptionalModalFrameOverlayRegistrar } from '@daoyuan/content/modal/frame/overlay';
import { createResolvedTermMatcher, resolveTermCandidates } from '@daoyuan/content/terms/domain';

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
  value: string;
  characterNames: string[];
  excludeNames: ReadonlySet<string> | readonly string[];
  onNavigate?: (name: string) => void;
  onNavigateCharacterLink?: (link: MarkdownTermLink, term: string) => void;
  onNavigateLoreLink?: (link: MarkdownTermLink, term: string) => void;
  onIntentPrefetchCharacter?: (name: string) => void;
  onIntentPrefetchCharacterLink?: (link: MarkdownTermLink, term: string) => void;
  onIntentPrefetchLoreLink?: (link: MarkdownTermLink, term: string) => void;
  linkCharacters?: boolean;
  characterLinks?: readonly MarkdownTermLink[];
  loreLinks?: readonly MarkdownTermLink[];
  excludeLoreTerms?: readonly string[];
  onFragmentSelectionChange?: (fragment: string | null) => void;
  isFragmentShareOpen?: boolean;
  sharedMessageDismissSignal?: number;
  sharedFragment?: string;
  sharedMessage?: string;
  searchQuery?: string;
  termLinkNavigation?: 'client' | 'document';
  SharedFragmentHighlightComponent?: ComponentType<SharedFragmentHighlightProps>;
  LinkComponent?: ComponentType<MarkdownLinkComponentProps>;
}

const MOBILE_MODAL_MAX_WIDTH_REM = 45;
const noopNavigate: NonNullable<MarkdownSectionProps['onNavigate']> = () => {};

function DocumentLink({ children, ...props }: MarkdownLinkComponentProps) {
  return <a {...props}>{children}</a>;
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

const remarkBreaks = unwrapDefault<Plugin<[], Root>>(
  remarkBreaksModule.default ?? remarkBreaksModule,
);

type MarkdownAnchorProps = ComponentPropsWithoutRef<'a'> & {
  node?: unknown;
};
type MarkdownAnchorIntentHandlers = Pick<MarkdownAnchorProps, 'onFocus' | 'onMouseEnter' | 'onTouchStart'>;

function characterUrlTransform(url: string): string {
  return (
    url.startsWith(CHARACTER_LINK_PROTOCOL)
    || url.startsWith(LORE_LINK_PROTOCOL)
    || url.startsWith(TERM_LINK_PROTOCOL)
    || url.startsWith(SHARE_HIGHLIGHT_PROTOCOL)
  ) ? url : defaultMarkdownUrlTransform(url);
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
  return candidate.linkKind === 'character' ? 'c-character-link' : 'c-lore-link';
}

function termPopoverRecord(candidate: MarkdownTermCandidate): TermPopoverRecord {
  return {
    id: candidate.id,
    kind: candidate.kind,
    title: candidate.title,
    href: candidate.href,
    category: candidate.category,
    summary: candidate.summary,
    badgeLabel: candidate.badgeLabel,
  };
}

function getMobileModalMaxWidthPx(): number {
  if (typeof window === 'undefined') return MOBILE_MODAL_MAX_WIDTH_REM * 16;
  const rootFontSize = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
  return MOBILE_MODAL_MAX_WIDTH_REM * rootFontSize;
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
  searchQuery = '',
  characterLinks,
  loreLinks,
  excludeLoreTerms = [],
  onNavigateCharacterLink,
  onNavigateLoreLink,
  onIntentPrefetchCharacter,
  onIntentPrefetchCharacterLink,
  onIntentPrefetchLoreLink,
  termLinkNavigation = 'client',
  SharedFragmentHighlightComponent,
  LinkComponent = DocumentLink,
}: MarkdownSectionProps) {
  const { locale } = useLocale();
  const t = useTranslations(markdownMessages);
  const sectionRef = useRef<HTMLElement>(null);
  const termPopoverOwner = useTermPopoverOwner(locale);
  const termPopoverOverlay = useTermPopoverModalOverlay(termPopoverOwner);
  const normalized = useMemo(() => normalizeMarkdown(value), [value]);
  const markdownCopyState = useMemo(() => createMarkdownSelectionCopyState(), []);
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
  const markdownTermCandidates = useMemo(() => buildMarkdownTermCandidates({
    locale,
    characterNames: linkCharacters ? characterTermNames : [],
    characterLinks: linkCharacters ? characterLinks : undefined,
    loreLinks,
    excludeCharacterTerms: characterExcludeNames,
    excludeLoreTerms: loreExcludeNames,
  }), [characterExcludeNames, characterLinks, characterTermNames, linkCharacters, locale, loreExcludeNames, loreLinks]);
  const markdownTermCandidateById = useMemo(
    () => new Map(markdownTermCandidates.map((candidate) => [candidate.id, candidate])),
    [markdownTermCandidates],
  );
  const markdownTermMatcher = useMemo(
    () => (markdownTermCandidates.length > 0 ? createResolvedTermMatcher(markdownTermCandidates) : null),
    [markdownTermCandidates],
  );
  const shareHighlightCandidates = useMemo(() => normalizeShareHighlightCandidates(sharedFragment), [sharedFragment]);
  const remarkPlugins = useMemo(() => {
    const plugins: PluggableList = [remarkBreaks];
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
  }, [markdownCopyState, markdownTermMatcher, searchQuery, shareHighlightCandidates]);

  const activateTermCandidate = useCallback((candidate: MarkdownTermCandidate, term: string) => {
    if (candidate.linkKind === 'character') {
      if (onNavigateCharacterLink && candidate.link.href) {
        onNavigateCharacterLink(candidate.link, term);
        return;
      }
      if (termLinkNavigation === 'document' && candidate.href) {
        navigateDocumentHref(candidate.href);
        return;
      }
      onNavigate(term);
      return;
    }

    if (onNavigateLoreLink) {
      onNavigateLoreLink(candidate.link, term);
      return;
    }
    if (termLinkNavigation === 'document' && candidate.href) {
      navigateDocumentHref(candidate.href);
    }
  }, [onNavigate, onNavigateCharacterLink, onNavigateLoreLink, termLinkNavigation]);

  const prefetchTermCandidate = useCallback((candidate: MarkdownTermCandidate, term: string) => {
    if (candidate.linkKind === 'character') {
      if (onIntentPrefetchCharacterLink && candidate.link.href) {
        onIntentPrefetchCharacterLink(candidate.link, term);
        return;
      }
      onIntentPrefetchCharacter?.(term);
      return;
    }

    onIntentPrefetchLoreLink?.(candidate.link, term);
  }, [
    onIntentPrefetchCharacter,
    onIntentPrefetchCharacterLink,
    onIntentPrefetchLoreLink,
  ]);

  const openTermPopover = useCallback((
    anchor: HTMLElement,
    candidate: MarkdownTermCandidate,
    term: string,
  ) => {
    const resolution = resolveTermCandidates(term, markdownTermCandidates);
    if (!resolution || resolution.candidates.length <= 1) {
      activateTermCandidate(candidate, term);
      return;
    }

    const activeOwner = termPopoverOwner;
    if (!activeOwner) return;

    const popover = activeOwner.mount({
      anchor,
      actionLabel: t('openEntry'),
      locale,
      records: {
        primary: termPopoverRecord(resolution.primary),
        alternatives: resolution.alternatives.map(termPopoverRecord),
      },
      onOpenRecord: (record) => {
        const selectedCandidate = markdownTermCandidateById.get(record.id);
        if (!selectedCandidate) return;
        activateTermCandidate(selectedCandidate, term);
        activeOwner.remove();
      },
      onClose: termPopoverOverlay.onClose,
    });
    termPopoverOverlay.onOpen(popover, anchor);
  }, [
    activateTermCandidate,
    markdownTermCandidateById,
    markdownTermCandidates,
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

          const resolution = resolveTermCandidates(parsed.term, markdownTermCandidates);
          const className = termLinkClassName(candidate);
          const intentHandlers = intentPrefetchHandlers(
            anchorProps,
            () => prefetchTermCandidate(candidate, parsed.term),
          );

          if (resolution && resolution.candidates.length > 1) {
            return (
              <a
                {...anchorProps}
                href={candidate.href || '#'}
                className={className}
                {...intentHandlers}
                onClick={(event) => {
                  event.preventDefault();
                  openTermPopover(event.currentTarget, candidate, parsed.term);
                }}
              >
                {children}
              </a>
            );
          }

          if (candidate.linkKind === 'character') {
            if (onNavigateCharacterLink && candidate.link.href) {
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
            if (termLinkNavigation === 'document' && candidate.href) {
              return (
                <a {...anchorProps} href={candidate.href} className={className}>
                  {children}
                </a>
              );
            }
            if (candidate.href) {
              return (
                <LinkComponent {...anchorProps} href={candidate.href} className={className}>
                  {children}
                </LinkComponent>
              );
            }
            return (
              <a
                {...anchorProps}
                className={className}
                role="button"
                tabIndex={0}
                {...intentHandlers}
                onClick={(event) => {
                  event.preventDefault();
                  activateTermCandidate(candidate, parsed.term);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' || event.key === ' ') {
                    event.preventDefault();
                    activateTermCandidate(candidate, parsed.term);
                  }
                }}
              >
                {children}
              </a>
            );
          }

          if (onNavigateLoreLink) {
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
          if (termLinkNavigation === 'document') {
            return (
              <a {...anchorProps} href={candidate.href} className={className}>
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
        if (href?.startsWith(CHARACTER_LINK_PROTOCOL)) {
          const name = decodeURIComponent(href.slice(CHARACTER_LINK_PROTOCOL.length));
          const characterLink = characterLinkByTerm.get(name);
          if (characterLink) {
            if (onNavigateCharacterLink) {
              return (
                <a
                  {...anchorProps}
                  href={characterLink.href}
                  className="c-character-link"
                  {...intentPrefetchHandlers(anchorProps, onIntentPrefetchCharacterLink ? () => onIntentPrefetchCharacterLink(characterLink, name) : undefined)}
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
                <a {...anchorProps} href={characterLink.href} className="c-character-link">
                  {children}
                </a>
              );
            }
            return (
              <LinkComponent {...anchorProps} href={characterLink.href} className="c-character-link">
                {children}
              </LinkComponent>
            );
          }
          return (
            <a
              {...anchorProps}
              className="c-character-link"
              role="button"
              tabIndex={0}
              {...intentPrefetchHandlers(anchorProps, onIntentPrefetchCharacter ? () => onIntentPrefetchCharacter(name) : undefined)}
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
                  {...anchorProps}
                  href={loreLink.href}
                  className="c-lore-link"
                  {...intentPrefetchHandlers(anchorProps, onIntentPrefetchLoreLink ? () => onIntentPrefetchLoreLink(loreLink, term) : undefined)}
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
                <a {...anchorProps} href={loreLink.href} className="c-lore-link">
                  {children}
                </a>
              );
            }
            return (
              <LinkComponent {...anchorProps} href={loreLink.href} className="c-lore-link">
                {children}
              </LinkComponent>
            );
          }
        }
        return <a {...anchorProps} href={href}>{children}</a>;
      },
    }),
    [
      SharedFragmentHighlightComponent,
      LinkComponent,
      activateTermCandidate,
      characterLinkByTerm,
      loreLinkByTerm,
      markdownTermCandidateById,
      markdownTermCandidates,
      onIntentPrefetchCharacter,
      onIntentPrefetchCharacterLink,
      onIntentPrefetchLoreLink,
      onNavigate,
      onNavigateCharacterLink,
      onNavigateLoreLink,
      openTermPopover,
      prefetchTermCandidate,
      sharedMessage,
      sharedMessageDismissSignal,
      termLinkNavigation,
    ],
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
      onCopy={handleCopy}
      onMouseUp={() => window.setTimeout(updateFragmentSelection, 0)}
      onKeyUp={updateFragmentSelection}
    >
      <Markdown
        components={components}
        remarkPlugins={remarkPlugins}
        skipHtml={false}
        source={normalized}
        urlTransform={characterUrlTransform}
      />
    </section>
  );
}
