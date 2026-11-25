'use client';

import { memo } from 'react';
import type { Route } from 'next';
import {
  MarkdownSection as CatalogMarkdownSection,
  type MarkdownLinkComponentProps,
  type MarkdownSectionProps as CatalogMarkdownProps,
} from '@daoyuan/term-popover/markdown';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { useSearchHighlightQuery } from '@/shared/search/SearchHighlight';

function WikiIntentPrefetchLink({ href, ...props }: MarkdownLinkComponentProps) {
  return <IntentPrefetchLink {...props} href={href as Route} prefetchMode="full" />;
}

/** Each Wiki reader knows whether it is showing builtin prose or a published Workshop entry. */
type MarkdownSectionProps = CatalogMarkdownProps & Required<Pick<CatalogMarkdownProps, 'sourceKind'>>;

export const MarkdownSection = memo(function MarkdownSection(props: MarkdownSectionProps) {
  const searchQuery = useSearchHighlightQuery();

  return (
    <CatalogMarkdownSection
      {...props}
      searchQuery={props.searchQuery ?? searchQuery}
      LinkComponent={WikiIntentPrefetchLink}
    />
  );
});

export type { MarkdownSectionProps };
export type { MarkdownTermLink } from '@daoyuan/term-popover/markdown';
