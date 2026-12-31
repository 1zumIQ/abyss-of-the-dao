// @vitest-environment node

import { describe, expect, it } from 'vitest';
import { PREVIEW_DIAGNOSTICS_MARKER } from '@daoyuan/terms-widget/loader/preview-diagnostics/marker';
import { assertTermWidgetLoaderVariant } from './script-loader-variant';

function loaders(source: string) {
  return [
    { relativePath: 'daoyuan-term-widget.js', bytes: source },
    { relativePath: 'daoyuan-term-widget.min.js', bytes: Buffer.from(source) },
  ];
}

describe('assertTermWidgetLoaderVariant', () => {
  it('requires diagnostics in both preview loaders', () => {
    expect(() => assertTermWidgetLoaderVariant(
      'preview',
      loaders(PREVIEW_DIAGNOSTICS_MARKER),
    )).not.toThrow();
    expect(() => assertTermWidgetLoaderVariant('preview', loaders('plain loader')))
      .toThrow('Preview Term Widget loader is missing diagnostics');
  });

  it('rejects diagnostics from production loaders', () => {
    expect(() => assertTermWidgetLoaderVariant('prod', loaders('plain loader'))).not.toThrow();
    expect(() => assertTermWidgetLoaderVariant(
      'prod',
      loaders(PREVIEW_DIAGNOSTICS_MARKER),
    )).toThrow('Production Term Widget loader contains preview diagnostics');
  });
});
