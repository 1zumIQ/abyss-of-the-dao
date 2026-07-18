import { describe, expect, it } from '@jest/globals';

import { rewriteCssResourceReferences } from './css';

const renameSnow = (source: string) => rewriteCssResourceReferences({
  source,
  sourcePath: 'assets/theme.css',
  fromPath: 'assets/snow.webp',
  toPath: 'assets/portraits/snow.webp',
});

describe('CSS resource references', () => {
  it('rewrites quoted and unquoted declaration url() references', () => {
    const result = renameSnow([
      '.hero {',
      '  background: url(./snow.webp) center / cover;',
      '  mask-image: URL("snow.webp");',
      '}',
    ].join('\n'));

    expect(result.changed).toBe(true);
    expect(result.source).toContain('url(./portraits/snow.webp)');
    expect(result.source).toContain('URL("./portraits/snow.webp")');
  });

  it('clears only the matching url() destination and preserves the declaration', () => {
    const result = rewriteCssResourceReferences({
      source: '.hero { background: black url("./snow.webp") center / cover no-repeat; }',
      sourcePath: 'assets/theme.css',
      fromPath: 'assets/snow.webp',
      toPath: null,
    });

    expect(result.changed).toBe(true);
    expect(result.source).toBe(
      '.hero { background: black url("") center / cover no-repeat; }',
    );
  });

  it('does not rewrite @import, comments, strings, external URLs, or unsafe references', () => {
    const source = [
      '@import url("./snow.webp");',
      '/* url(./snow.webp) */',
      '.hero {',
      '  content: "url(./snow.webp)";',
      '  background: url(https://cdn.example/snow.webp);',
      '  border-image: url(./snow.webp?v=1);',
      '}',
    ].join('\n');

    expect(renameSnow(source)).toEqual({ source, changed: false });
  });

  it('preserves @import while rewriting a declaration in the same stylesheet', () => {
    const result = renameSnow([
      '@import url("./snow.webp");',
      '.hero { background: url("./snow.webp"); }',
    ].join('\n'));

    expect(result.changed).toBe(true);
    expect(result.source).toContain('@import url("./snow.webp");');
    expect(result.source).toContain('background: url("./portraits/snow.webp")');
  });

  it('rewrites every nested declaration url() and is stable when repeated', () => {
    const result = renameSnow(
      '.hero { background-image: image-set(url(./snow.webp) 1x, url("snow.webp") 2x); }',
    );

    expect(result.source).toBe(
      '.hero { background-image: image-set(url(./portraits/snow.webp) 1x, url("./portraits/snow.webp") 2x); }',
    );
    expect(renameSnow(result.source)).toEqual({ source: result.source, changed: false });
  });

  it('does not serialize CSS when no declaration destination matches', () => {
    const source = '.hero{color:red}';
    expect(renameSnow(source)).toEqual({ source, changed: false });
  });

  it('reports malformed CSS with a stable error and no source disclosure', () => {
    let error: unknown;
    try {
      renameSnow('.hero { background: url(./snow.webp);');
    } catch (caught) {
      error = caught;
    }
    expect(error).toMatchObject({
      code: 'CSS_PARSE_FAILED',
      message: 'Workshop CSS could not be parsed',
    });
  });
});
