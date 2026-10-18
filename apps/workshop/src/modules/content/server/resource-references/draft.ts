import 'server-only';

import type {
  DraftResourceReferenceSources,
  RewrittenDraftResourceReferences,
  RewriteDraftResourceReferencesMutation,
} from './contracts';
import { ResourceReferenceRewriteError } from './contracts';
import { rewriteCssResourceReferences } from './css';
import { rewriteMarkdownResourceReferences } from './markdown';

const README_VIRTUAL_PATH = 'README.md';

function assertExactStyleOrder(
  styles: Readonly<Record<string, string>>,
  styleOrder: readonly string[],
): void {
  const stylePaths = Object.keys(styles);
  const orderedPaths = new Set(styleOrder);
  if (
    orderedPaths.size !== styleOrder.length
    || orderedPaths.size !== stylePaths.length
    || stylePaths.some((path) => !orderedPaths.has(path))
  ) {
    throw new ResourceReferenceRewriteError('STYLE_ORDER_INVALID');
  }
}

export function rewriteDraftResourceReferences(
  sources: DraftResourceReferenceSources,
  mutation: RewriteDraftResourceReferencesMutation,
): RewrittenDraftResourceReferences {
  assertExactStyleOrder(sources.styles, sources.styleOrder);
  let changed = false;

  const rewrittenReadme = sources.readme === null
    ? null
    : rewriteMarkdownResourceReferences({
      source: sources.readme,
      sourcePath: README_VIRTUAL_PATH,
      ...mutation,
    });
  changed ||= rewrittenReadme?.changed ?? false;

  const styles: Record<string, string> = { ...sources.styles };
  for (const stylePath of sources.styleOrder) {
    const styleSource = sources.styles[stylePath];
    if (typeof styleSource !== 'string') {
      throw new ResourceReferenceRewriteError('STYLE_ORDER_INVALID');
    }
    const rewrittenStyle = rewriteCssResourceReferences({
      source: styleSource,
      sourcePath: stylePath,
      ...mutation,
    });
    styles[stylePath] = rewrittenStyle.source;
    changed ||= rewrittenStyle.changed;
  }

  return {
    readme: rewrittenReadme?.source ?? null,
    styles,
    changed,
  };
}
