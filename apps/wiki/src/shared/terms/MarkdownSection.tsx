'use client';

import { memo, useEffect } from 'react';
import type { Route } from 'next';
import { hasTemplateCode } from '@daoyuan/content/template-markdown';
import {
  MarkdownSection as CatalogMarkdownSection,
  type MarkdownLinkComponentProps,
  type MarkdownSectionProps as CatalogMarkdownProps,
} from '@daoyuan/term-popover/markdown';
import { IntentPrefetchLink } from '@daoyuan/ui/intent-prefetch-link';
import { TemplateSourceSwitch } from '@daoyuan/ui/template-source';
import { useSearchHighlightQuery } from '@/shared/search/SearchHighlight';

function WikiIntentPrefetchLink({ href, ...props }: MarkdownLinkComponentProps) {
  return <IntentPrefetchLink {...props} href={href as Route} prefetchMode="full" />;
}

/** Each Wiki reader knows whether it is showing builtin prose or a published Workshop entry. */
type MarkdownSectionProps = CatalogMarkdownProps & Required<Pick<CatalogMarkdownProps, 'sourceKind'>>;

function ReadingSection(props: MarkdownSectionProps) {
  const searchQuery = useSearchHighlightQuery();
  const { onFragmentSelectionChange } = props;
  // The source view shows no selected passage, so none stays offered for sharing.
  useEffect(() => () => onFragmentSelectionChange?.(null), [onFragmentSelectionChange]);

  return (
    <CatalogMarkdownSection
      {...props}
      searchQuery={props.searchQuery ?? searchQuery}
      LinkComponent={WikiIntentPrefetchLink}
    />
  );
}

/** An entry's body. A Workshop body with template code can also be read as its source. */
export const MarkdownSection = memo(function MarkdownSection(props: MarkdownSectionProps) {
  const reading = <ReadingSection {...props} />;
  return props.sourceKind === 'workshop' && hasTemplateCode(props.value) ? (
    <TemplateSourceSwitch key={props.value} source={props.value}>{reading}</TemplateSourceSwitch>
  ) : reading;
});

export type { MarkdownSectionProps };
export type { MarkdownTermLink } from '@daoyuan/term-popover/markdown';
