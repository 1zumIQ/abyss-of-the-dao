'use client';

import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { type ComponentType, type ReactNode, useCallback, useEffect, useMemo, useRef } from 'react';
import { DocumentLink } from '@daoyuan/ui/document-link';
import {
  createTermPopoverOwner,
  navigateDocumentHref,
  type DaoTermPopoverElement,
  type TermPopoverOwner,
} from '@daoyuan/term-popover/element';
import { useOptionalModalFrameOverlayRegistrar } from '@daoyuan/modal/frame/overlay';
import { isMobileModalViewport } from '@daoyuan/modal/layout';
import type { MarkdownBodyMarks, MarkdownBodySource } from '@daoyuan/term-popover/body';
import { buildMarkdownTermCandidates, type MarkdownTermCandidate } from '@daoyuan/term-popover/body/terms';
import { resolveTermCandidates, type CatalogTermLink } from '@daoyuan/content/terms/domain';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { BrowserRenderedBody } from './browser-renderer';
import {
  MarkdownLinkProvider,
  type MarkdownLinkBehavior,
  type MarkdownLinkComponentProps,
  type SharedFragmentHighlightProps,
} from '@daoyuan/term-popover/links';
import { markdownMessages } from './messages';
import { loadedMarkdownRenderer, preloadMarkdownRenderer } from './renderer-loader';
import { normalizeSelectedFragment } from './selected-fragment';

/** A body its page rendered on the server, with the shared passage it already marks. */
export type RenderedMarkdownBody = Readonly<{ content: ReactNode } & Pick<MarkdownBodyMarks, 'sharedFragment'>>;

export interface MarkdownSectionProps extends MarkdownBodyMarks {
  source: MarkdownBodySource;
  /** The server's rendering of `source`; without it, as for a release the reader switched to, the browser draws the body. */
  body?: RenderedMarkdownBody;
  onNavigateCharacterLink?: (link: CatalogTermLink, term: string) => void;
  onNavigateLoreLink?: (link: CatalogTermLink, term: string) => void;
  onIntentPrefetchCharacterLink?: (link: CatalogTermLink, term: string) => void;
  onIntentPrefetchLoreLink?: (link: CatalogTermLink, term: string) => void;
  onFragmentSelectionChange?: (fragment: string | null) => void;
  isFragmentShareOpen?: boolean;
  sharedMessage?: string;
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

/** What a term's card calls the kind of entry it names. */
function termBadgeLabel({ kind, category }: MarkdownTermCandidate, locale: Locale): string {
  return kind === 'lore' && category
    ? translate(markdownMessages, locale, 'loreCategory', { category })
    : translate(markdownMessages, locale, kind);
}

/** A body with what a reader does in it: follow and choose terms, select and copy a passage. */
export function MarkdownSection({
  source,
  body,
  onFragmentSelectionChange,
  isFragmentShareOpen = false,
  sharedFragment,
  sharedMessage,
  searchQuery = '',
  onNavigateCharacterLink,
  onNavigateLoreLink,
  onIntentPrefetchCharacterLink,
  onIntentPrefetchLoreLink,
  termLinkNavigation = 'client',
  navigateTermHref = navigateDocumentHref,
  SharedFragmentHighlightComponent,
  LinkComponent = DocumentLink,
}: MarkdownSectionProps) {
  const { value } = source;
  const { locale } = useLocale();
  const t = useTranslations(markdownMessages);
  const sectionRef = useRef<HTMLElement>(null);
  const termPopoverOwner = useTermPopoverOwner(locale);
  const termPopoverOverlay = useTermPopoverModalOverlay(termPopoverOwner);
  // The page cannot know a reader's search, nor a share landed before this body's page was rendered.
  const isRendered = body !== undefined && !searchQuery.trim() && (!sharedFragment || sharedFragment === body.sharedFragment);
  const shownFragment = isRendered ? body.sharedFragment : sharedFragment;

  const linkBehavior = useMemo<MarkdownLinkBehavior>(() => {
    const host = {
      character: { navigate: onNavigateCharacterLink, prefetch: onIntentPrefetchCharacterLink },
      lore: { navigate: onNavigateLoreLink, prefetch: onIntentPrefetchLoreLink },
    } satisfies Record<WikiEntryKind, object>;
    // Built on the first use of a link; most bodies are only read.
    let candidates: MarkdownTermCandidate[] | undefined;
    const resolveTerm = (term: string) => resolveTermCandidates(term, candidates ??= buildMarkdownTermCandidates(source));
    const open = (candidate: MarkdownTermCandidate, term: string) => {
      const { navigate } = host[candidate.kind];
      if (navigate) navigate(candidate.link, term);
      else if (termLinkNavigation === 'document') navigateTermHref(candidate.href);
    };
    return {
      isHostNavigated: (kind) => host[kind].navigate !== undefined,
      openTerm: (term) => {
        const resolution = resolveTerm(term);
        if (resolution) open(resolution.primary, term);
      },
      prefetchTerm: (term) => {
        const candidate = resolveTerm(term)?.primary;
        if (candidate) host[candidate.kind].prefetch?.(candidate.link, term);
      },
      chooseTerm: (anchor, term) => {
        const resolution = resolveTerm(term);
        if (!resolution || !termPopoverOwner) return;
        const record = (candidate: MarkdownTermCandidate) => ({ ...candidate, badgeLabel: termBadgeLabel(candidate, locale) });
        const popover = termPopoverOwner.mount({
          anchor,
          actionLabel: t('openEntry'),
          locale,
          records: { primary: record(resolution.primary), alternatives: resolution.alternatives.map(record) },
          onOpenRecord: ({ id }) => {
            const chosen = resolution.candidates.find((candidate) => candidate.id === id);
            if (!chosen) return;
            open(chosen, term);
            termPopoverOwner.remove();
          },
          onClose: termPopoverOverlay.onClose,
        });
        termPopoverOverlay.onOpen(popover, anchor);
      },
      LinkComponent,
      SharedFragmentHighlightComponent,
      sharedMessage,
    };
  }, [
    LinkComponent,
    SharedFragmentHighlightComponent,
    locale,
    navigateTermHref,
    onIntentPrefetchCharacterLink,
    onIntentPrefetchLoreLink,
    onNavigateCharacterLink,
    onNavigateLoreLink,
    sharedMessage,
    source,
    t,
    termLinkNavigation,
    termPopoverOverlay,
    termPopoverOwner,
  ]);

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

  // Copying is synchronous, so the parser loads when a selection begins here.
  useEffect(() => {
    const preloadForSelection = () => {
      const section = sectionRef.current;
      const selection = window.getSelection();
      if (section && selection && !selection.isCollapsed && selectionWithinElement(selection, section)) void preloadMarkdownRenderer();
    };
    // A visitor can select a passage before the page hydrates.
    preloadForSelection();
    document.addEventListener('selectionchange', preloadForSelection);
    return () => document.removeEventListener('selectionchange', preloadForSelection);
  }, []);

  useEffect(() => {
    if (!value) return;
    if (!onFragmentSelectionChange) return;
    if (isFragmentShareOpen) return;

    const handleSelectionChange = () => {
      selectionRead.arm(0, updateFragmentSelection);
    };

    // A visitor can finish selecting a passage before the sharing probe answers.
    updateFragmentSelection();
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
      onCopy={(event) => loadedMarkdownRenderer()?.copyMarkdownSelection(
        event.nativeEvent,
        sectionRef.current,
        source,
        { sharedFragment: shownFragment, searchQuery },
      )}
      onMouseUp={() => selectionRead.arm(0, updateFragmentSelection)}
      onKeyUp={updateFragmentSelection}
    >
      <MarkdownLinkProvider value={linkBehavior}>
        {isRendered ? body.content : (
          <BrowserRenderedBody
            pending={body?.content}
            source={source}
            sharedFragment={sharedFragment}
            searchQuery={searchQuery}
          />
        )}
      </MarkdownLinkProvider>
    </section>
  );
}
