import { useMemo } from 'react';
import { MarkdownBody, type MarkdownBodySource } from '@daoyuan/term-popover/body';
import { MarkdownSection, type MarkdownSectionProps } from '../MarkdownSection';

type RenderedSectionProps = Omit<MarkdownSectionProps, 'source' | 'body'> & Partial<MarkdownBodySource> & Pick<MarkdownBodySource, 'value'>;

/** A section over the body its page rendered, as a route composes them. */
export function RenderedSection({
  sourceKind = 'builtin',
  value,
  characterLinks,
  loreLinks,
  excludeNames,
  excludeLoreTerms,
  ...section
}: RenderedSectionProps) {
  const source = useMemo<MarkdownBodySource>(
    () => ({ sourceKind, value, characterLinks, loreLinks, excludeNames, excludeLoreTerms }),
    [characterLinks, excludeLoreTerms, excludeNames, loreLinks, sourceKind, value],
  );
  const { sharedFragment } = section;
  return (
    <MarkdownSection
      {...section}
      source={source}
      body={{ content: <MarkdownBody source={source} sharedFragment={sharedFragment} />, sharedFragment }}
    />
  );
}
