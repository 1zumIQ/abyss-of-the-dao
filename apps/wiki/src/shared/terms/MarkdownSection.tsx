'use client';

import { memo, useEffect } from 'react';
import type { Route } from 'next';
import { hasTemplateCode } from '@daoyuan/content/template-markdown';
import {
  MarkdownSection as CatalogMarkdownSection,
  type MarkdownSectionProps as CatalogMarkdownProps,
} from '@daoyuan/term-popover/markdown';
import type { MarkdownLinkComponentProps } from '@daoyuan/term-popover/links';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { TemplateSourceSwitch } from '@daoyuan/ui/template-source';
import { useSearchHighlightQuery } from '@/shared/search/SearchHighlight';

function WikiIntentPrefetchLink({ href, ...props }: MarkdownLinkComponentProps) {
  return <IntentPrefetchLink {...props} href={href as Route} prefetchMode="full" />;
}

type MarkdownSectionProps = Omit<CatalogMarkdownProps, 'searchQuery' | 'LinkComponent'>;

function ReadingSection(props: MarkdownSectionProps) {
  const searchQuery = useSearchHighlightQuery();
  const { onFragmentSelectionChange } = props;
  // The source view shows no selected passage, so none stays offered for sharing.
  useEffect(() => () => onFragmentSelectionChange?.(null), [onFragmentSelectionChange]);

  return <CatalogMarkdownSection {...props} searchQuery={searchQuery} LinkComponent={WikiIntentPrefetchLink} />;
}

/** An entry's body. A Workshop body with template code can also be read as its source. */
export const MarkdownSection = memo(function MarkdownSection(props: MarkdownSectionProps) {
  const { sourceKind, value } = props.source;
  const reading = <ReadingSection {...props} />;
  return sourceKind === 'workshop' && hasTemplateCode(value) ? (
    <TemplateSourceSwitch key={value} source={value}>{reading}</TemplateSourceSwitch>
  ) : reading;
});
