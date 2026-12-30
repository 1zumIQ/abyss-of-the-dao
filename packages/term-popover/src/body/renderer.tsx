import { memo } from 'react';
import { createResolvedTermMatcher } from '@daoyuan/content/terms/domain';
import { parseTemplateMarkdown } from '@daoyuan/ui/template-markdown';
import { MarkdownBody } from './MarkdownBody';
import { bodyFormats, markdownBodyPlugins, type MarkdownBodyMarks } from './markdown-plugins';
import { copyMarkdownSelectionToClipboard } from './markdown-selection-copy';
import { buildMarkdownTermCandidates, type MarkdownBodySource } from './terms';

/** The Markdown parser in the browser: the section loads this module only when it has to draw or copy a body itself. */

export const BrowserMarkdownBody = memo(MarkdownBody);

/** Copies the selected passage as Markdown. */
export function copyMarkdownSelection(
  event: ClipboardEvent,
  root: HTMLElement | null,
  source: MarkdownBodySource,
  marks: MarkdownBodyMarks,
): void {
  copyMarkdownSelectionToClipboard({
    event,
    root,
    parse: () => parseTemplateMarkdown({
      prepareSource: bodyFormats[source.sourceKind].prepareSource,
      source: source.value,
      remarkPlugins: markdownBodyPlugins(
        source.sourceKind,
        createResolvedTermMatcher(buildMarkdownTermCandidates(source)),
        marks,
      ),
    }),
  });
}
