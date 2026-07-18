import { describe, expect, it } from '@jest/globals';

import { rewriteDraftResourceReferences } from './draft';

const invalidStyleOrders: Array<{
  styles: Record<string, string>;
  styleOrder: string[];
}> = [
  { styles: { 'assets/theme.css': '' }, styleOrder: [] },
  { styles: {}, styleOrder: ['assets/theme.css'] },
  { styles: { 'assets/theme.css': '' }, styleOrder: ['assets/theme.css', 'assets/theme.css'] },
];

describe('Draft resource references', () => {
  it('rewrites README and every CSS file using each file directory', () => {
    const result = rewriteDraftResourceReferences({
      readme: '![snow](./assets/snow.webp)',
      styles: {
        'assets/theme.css': '.hero { background: url(./snow.webp); }',
        'assets/themes/night.css': '.hero { background: url(../snow.webp); }',
      },
      styleOrder: ['assets/theme.css', 'assets/themes/night.css'],
    }, {
      fromPath: 'assets/snow.webp',
      toPath: 'assets/portraits/snow.webp',
    });

    expect(result.changed).toBe(true);
    expect(result.readme).toContain('./assets/portraits/snow.webp');
    expect(result.styles['assets/theme.css']).toContain('./portraits/snow.webp');
    expect(result.styles['assets/themes/night.css']).toContain('../portraits/snow.webp');
  });

  it('preserves null README and returns unchanged sources when nothing matches', () => {
    const styles = { 'assets/theme.css': '.hero { color: red; }' };
    expect(rewriteDraftResourceReferences({
      readme: null,
      styles,
      styleOrder: ['assets/theme.css'],
    }, {
      fromPath: 'assets/snow.webp',
      toPath: null,
    })).toEqual({
      readme: null,
      styles,
      changed: false,
    });
  });

  it.each(invalidStyleOrders)(
    'rejects a style order that is not an exact permutation',
    ({ styles, styleOrder }) => {
      let error: unknown;
      try {
        rewriteDraftResourceReferences({
          readme: null,
          styles,
          styleOrder,
        }, {
          fromPath: 'assets/snow.webp',
          toPath: null,
        });
      } catch (caught) {
        error = caught;
      }
      expect(error).toMatchObject({ code: 'STYLE_ORDER_INVALID' });
    },
  );
});
