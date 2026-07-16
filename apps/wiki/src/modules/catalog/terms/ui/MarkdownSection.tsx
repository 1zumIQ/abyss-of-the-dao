'use client';

import type { Route } from 'next';
import { MarkdownSection as CatalogMarkdownSection, type MarkdownLinkComponentProps, type MarkdownSectionProps, } from '@daoyuan/catalog/terms/popover/markdown';
import { IntentPrefetchLink } from '@/shared/ui';

function WikiIntentPrefetchLink({ href, ...props }: MarkdownLinkComponentProps) {
  return <IntentPrefetchLink {...props} href={href as Route} />;
}

export function MarkdownSection(props: MarkdownSectionProps) {
  return <CatalogMarkdownSection {...props} LinkComponent={WikiIntentPrefetchLink} />;
}

export type { MarkdownSectionProps };
export type { MarkdownTermLink } from '@daoyuan/catalog/terms/popover/markdown';
