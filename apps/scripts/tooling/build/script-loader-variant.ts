import type { ScriptChannel } from '../release/script-release-manifest';

export const PREVIEW_DIAGNOSTICS_MARKER = 'data-daoyuan-term-preview-diagnostics';

type ScriptLoaderVariantFile = {
  relativePath: string;
  bytes: Uint8Array | string;
};

export function assertTermWidgetLoaderVariant(
  channel: ScriptChannel,
  files: readonly ScriptLoaderVariantFile[],
): void {
  const loaders = files.filter(({ relativePath }) => (
    relativePath === 'daoyuan-term-widget.js'
    || relativePath === 'daoyuan-term-widget.min.js'
  ));
  if (loaders.length !== 2) {
    throw new Error(`Expected readable and minified Term Widget loaders, received ${loaders.length}.`);
  }

  for (const loader of loaders) {
    const source = typeof loader.bytes === 'string'
      ? loader.bytes
      : Buffer.from(loader.bytes).toString('utf8');
    const hasPreviewDiagnostics = source.includes(PREVIEW_DIAGNOSTICS_MARKER);
    if (channel === 'preview' && !hasPreviewDiagnostics) {
      throw new Error(`Preview Term Widget loader is missing diagnostics: ${loader.relativePath}`);
    }
    if (channel === 'prod' && hasPreviewDiagnostics) {
      throw new Error(`Production Term Widget loader contains preview diagnostics: ${loader.relativePath}`);
    }
  }
}
