'use client';

import { memo } from 'react';
import type { Route } from 'next';
import { MarkdownSection as CatalogMarkdownSection, type MarkdownLinkComponentProps, type MarkdownSectionProps, } from '@daoyuan/catalog/terms/popover/markdown';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { useSearchHighlightQuery } from '@/shared/ui/SearchHighlight';

function WikiIntentPrefetchLink({ href, ...props }: MarkdownLinkComponentProps) {
  return <IntentPrefetchLink {...props} href={href as Route} />;
}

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
export type { MarkdownTermLink } from '@daoyuan/catalog/terms/popover/markdown';
