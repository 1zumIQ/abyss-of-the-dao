import { PREVIEW_DIAGNOSTICS_MARKER } from '@daoyuan/terms-widget/loader/preview-diagnostics/marker';

import { SCRIPT_BUNDLES, type ScriptChannel } from '../release/script-release-manifest';

type ScriptLoaderVariantFile = {
  relativePath: string;
  bytes: Uint8Array | string;
};

export function assertTermWidgetLoaderVariant(
  channel: ScriptChannel,
  files: readonly ScriptLoaderVariantFile[],
): void {
  const loaders = files.filter(({ relativePath }) => (
    relativePath === SCRIPT_BUNDLES.loader
    || relativePath === SCRIPT_BUNDLES.loaderMin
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
