'use client';

import {
  createContext,
  useContext,
  type ComponentPropsWithoutRef,
  type ComponentType,
  type ReactNode,
} from 'react';
import type { WikiEntryKind } from '@daoyuan/content/wiki-dataset/identity';
import { DocumentLink } from '@daoyuan/ui/document-link';

export type MarkdownLinkComponentProps = Omit<ComponentPropsWithoutRef<'a'>, 'href'> & {
  href: string;
};

export type SharedFragmentHighlightProps = {
  children: ReactNode;
  message?: string;
  withCommentButton: boolean;
};

/** What the section around a body does for its links. */
export type MarkdownLinkBehavior = Readonly<{
  /** Whether the host handles a kind's links itself; without it, the link navigates by itself. */
  isHostNavigated(kind: WikiEntryKind): boolean;
  openTerm(term: string): void;
  chooseTerm(anchor: HTMLElement, term: string): void;
  prefetchTerm(term: string): void;
  LinkComponent: ComponentType<MarkdownLinkComponentProps>;
  SharedFragmentHighlightComponent?: ComponentType<SharedFragmentHighlightProps>;
  sharedMessage?: string;
}>;

const MarkdownLinkContext = createContext<MarkdownLinkBehavior | null>(null);
export const MarkdownLinkProvider = MarkdownLinkContext.Provider;

function useMarkdownLinkBehavior(): MarkdownLinkBehavior {
  const behavior = useContext(MarkdownLinkContext);
  if (!behavior) throw new Error('A Markdown body renders inside its MarkdownSection');
  return behavior;
}

/** A term of the body linked to its entry, or to the choice between the entries it names. */
export function MarkdownTermAnchor({ kind, term, isAmbiguous, ...anchorProps }: MarkdownLinkComponentProps & {
  kind: WikiEntryKind;
  term: string;
  isAmbiguous: boolean;
}) {
  const { isHostNavigated, openTerm, chooseTerm, prefetchTerm, LinkComponent } = useMarkdownLinkBehavior();
  const className = kind === 'character' ? 'c-character-link' : 'c-lore-link';
  if (!isAmbiguous && !isHostNavigated(kind)) return <LinkComponent {...anchorProps} className={className} />;

  const prefetch = () => prefetchTerm(term);
  return (
    <DocumentLink
      {...anchorProps}
      className={className}
      onFocus={prefetch}
      onMouseEnter={prefetch}
      onTouchStart={prefetch}
      onClick={(event) => {
        event.preventDefault();
        if (isAmbiguous) chooseTerm(event.currentTarget, term);
        else openTerm(term);
      }}
    />
  );
}

/** The passage a share points at. */
export function MarkdownSharedPassage({ children, withCommentButton }: Omit<SharedFragmentHighlightProps, 'message'>) {
  const { SharedFragmentHighlightComponent, sharedMessage } = useMarkdownLinkBehavior();
  return SharedFragmentHighlightComponent ? (
    <SharedFragmentHighlightComponent message={sharedMessage} withCommentButton={withCommentButton}>
      {children}
    </SharedFragmentHighlightComponent>
  ) : children;
}
