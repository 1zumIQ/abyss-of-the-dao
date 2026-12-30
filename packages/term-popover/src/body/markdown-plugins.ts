import remarkBreaks from 'remark-breaks';
import type { MarkdownRemarkPlugins } from '@daoyuan/ui/markdown';
import { prepareTemplateMarkdown } from '@daoyuan/content/template-markdown';
import { prepareCatalogMarkdown } from '@daoyuan/content/terms/markdown-text';
import type { ResolvedTermMatcher } from '@daoyuan/content/terms/domain';
import { remarkCopyNodeIds } from './markdown-selection-copy';
import type { MarkdownBodySource, MarkdownTermCandidate } from './terms';
import {
  normalizeShareHighlightCandidates,
  remarkResolvedTermLinks,
  remarkSearchHighlights,
  remarkShareHighlight,
} from './markdown-term-links';

/** What a reader's visit marks in a body: a shared passage and the words of a search. */
export type MarkdownBodyMarks = Readonly<{
  sharedFragment?: string;
  searchQuery?: string;
}>;

export const bodyFormats = {
  builtin: { prepareSource: prepareCatalogMarkdown, skipHtml: false, remarkPlugins: [remarkBreaks] },
  workshop: { prepareSource: prepareTemplateMarkdown, remarkPlugins: [] },
} satisfies Record<MarkdownBodySource['sourceKind'], object>;

/** The plugins that draw a body with its marks; the copy of a selection parses with the same ones. */
export function markdownBodyPlugins(
  sourceKind: MarkdownBodySource['sourceKind'],
  matcher: ResolvedTermMatcher<MarkdownTermCandidate>,
  { sharedFragment, searchQuery = '' }: MarkdownBodyMarks,
): MarkdownRemarkPlugins {
  const shared = normalizeShareHighlightCandidates(sharedFragment);
  return [
    ...bodyFormats[sourceKind].remarkPlugins,
    ...(shared.length > 0 ? [remarkShareHighlight(shared)] : []),
    remarkResolvedTermLinks(matcher),
    ...(searchQuery.trim() ? [remarkSearchHighlights(searchQuery)] : []),
    remarkCopyNodeIds,
  ];
}
