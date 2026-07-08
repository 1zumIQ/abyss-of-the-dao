'use client';

import { type ClipboardEvent, type ComponentPropsWithoutRef, useCallback, useEffect, useMemo, useRef } from 'react';
import * as ReactMarkdownModule from 'react-markdown';
import type { Components } from 'react-markdown';
import * as remarkBreaksModule from 'remark-breaks';
import type { Root } from 'mdast';
import type { Plugin, PluggableList } from 'unified';
import { IntentPrefetchLink } from './IntentPrefetchLink';
import { SharedFragmentHighlight } from './SharedFragmentHighlight';
import {
  CHARACTER_LINK_PROTOCOL,
  LORE_LINK_PROTOCOL,
  SHARE_HIGHLIGHT_PROTOCOL,
  buildNamePattern,
  linkMapFromTerms,
  normalizeMarkdown,
  normalizeSelectedFragment,
  normalizeShareHighlightCandidates,
  remarkShareHighlight,
  remarkTermLinks,
  type MarkdownTermLink,
} from './markdownTermLinks';
import {
  copyMarkdownSelectionToClipboard,
  createMarkdownSelectionCopyState,
} from './markdownSelectionCopy';

export type { MarkdownTermLink } from './markdownTermLinks';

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
  termLinkNavigation?: 'client' | 'document';
}

const MOBILE_MODAL_MAX_WIDTH_REM = 45;
const noopNavigate: NonNullable<MarkdownSectionProps['onNavigate']> = () => {};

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

type MarkdownAnchorProps = ComponentPropsWithoutRef<'a'> & {
  node?: unknown;
};
type MarkdownAnchorIntentHandlers = Pick<MarkdownAnchorProps, 'onFocus' | 'onMouseEnter' | 'onTouchStart'>;

function characterUrlTransform(url: string): string {
  return url.startsWith(CHARACTER_LINK_PROTOCOL) || url.startsWith(LORE_LINK_PROTOCOL) || url.startsWith(SHARE_HIGHLIGHT_PROTOCOL) ? url : defaultUrlTransform(url);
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
  onIntentPrefetchCharacter,
  onIntentPrefetchCharacterLink,
  onIntentPrefetchLoreLink,
  termLinkNavigation = 'client',
}: MarkdownSectionProps) {
  const sectionRef = useRef<HTMLElement>(null);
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
    plugins.push(markdownCopyState.plugin);
    return plugins;
  }, [characterExcludeNames, linkCharacters, loreExcludeNames, loreNamePattern, markdownCopyState, namePattern, shareHighlightCandidates]);

  const components = useMemo<Components>(
    () => ({
      h1: 'h4',
      h2: 'h4',
      h3: 'h4',
      h4: 'h4',
      h5: 'h4',
      h6: 'h4',
      a: ({ href, children, node: _node, ...anchorProps }: MarkdownAnchorProps) => {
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
              <IntentPrefetchLink {...anchorProps} href={characterLink.href as import('next').Route} className="c-character-link">
                {children}
              </IntentPrefetchLink>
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
              <IntentPrefetchLink {...anchorProps} href={loreLink.href as import('next').Route} className="c-lore-link">
                {children}
              </IntentPrefetchLink>
            );
          }
        }
        return <a {...anchorProps} href={href}>{children}</a>;
      },
    }),
    [
      characterLinkByTerm,
      loreLinkByTerm,
      onIntentPrefetchCharacter,
      onIntentPrefetchCharacterLink,
      onIntentPrefetchLoreLink,
      onNavigate,
      onNavigateCharacterLink,
      onNavigateLoreLink,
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
