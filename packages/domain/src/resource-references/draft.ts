import 'server-only';

import type {
  DraftResourceReferenceSources,
  RewrittenDraftResourceReferences,
  RewriteDraftResourceReferencesMutation,
} from './contracts';
import { rewriteCssResourceReferences } from './css';
import { rewriteMarkdownResourceReferences } from './markdown';

import { WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH } from '@daoyuan/domain/mod-content';
import { isWorkshopEntityEntry, isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';

export function rewriteDraftResourceReferences(
  sources: DraftResourceReferenceSources,
  mutation: RewriteDraftResourceReferencesMutation,
): RewrittenDraftResourceReferences {
  let changed = false;

  const entryContents: Record<string, string> = {};
  for (const [entryId, entry] of Object.entries(sources.entries)) {
    // A replacement holds no Markdown body of its own; its patch is evaluated as written.
    if (isWorkshopReplacementEntry(entry) || !isWorkshopEntityEntry(entry)) continue;
    const rewrittenContent = rewriteMarkdownResourceReferences({
      source: entry.content.worldbook.content,
      sourcePath: WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH,
      ...mutation,
    });
    entryContents[entryId] = rewrittenContent.source;
    changed ||= rewrittenContent.changed;
  }

  const rewrittenReadme = sources.readme === null
    ? null
    : rewriteMarkdownResourceReferences({
      source: sources.readme,
      sourcePath: WORKSHOP_PACKAGE_MARKDOWN_VIRTUAL_PATH,
      ...mutation,
    });
  changed ||= rewrittenReadme?.changed ?? false;

  const styles: Record<string, string> = {};
  for (const [stylePath, source] of Object.entries(sources.styles)) {
    const rewrittenStyle = rewriteCssResourceReferences({ source, sourcePath: stylePath, ...mutation });
    styles[stylePath] = rewrittenStyle.source;
    changed ||= rewrittenStyle.changed;
  }

  return {
    entryContents,
    readme: rewrittenReadme?.source ?? null,
    styles,
    changed,
  };
}
