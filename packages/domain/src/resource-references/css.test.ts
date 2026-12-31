import { describe, expect, it } from 'vitest';

import {
  inspectCssResourceReferences,
  rewriteCssResourceReferences,
  transformCssResourceReferences,
} from './css';

const renameSnow = (source: string) => rewriteCssResourceReferences({
  source,
  sourcePath: 'assets/theme.css',
  fromPath: 'assets/snow.webp',
  toPath: 'assets/portraits/snow.webp',
});

describe('CSS resource references', () => {
  it('supports publication destinations through the shared AST transformer', () => {
    const result = transformCssResourceReferences({
      source: '.hero { background: url(./snow.webp); }',
      transformDestination: () => 'https://public.example/snow.webp',
    });

    expect(result).toEqual({
      source: '.hero { background: url(https://public.example/snow.webp); }',
      changed: true,
    });
  });

  it('inspects and transforms resource destinations in at-rule parameters', () => {
    const source = [
      '@namespace svg url(./snow.webp);',
      '@supports (background-image: url("./snow.webp")) {',
      '  .hero { color: white; }',
      '}',
    ].join('\n');
    expect(inspectCssResourceReferences(source).references.map(({ destination }) => destination))
      .toEqual(['./snow.webp', './snow.webp']);

    const result = transformCssResourceReferences({
      source,
      transformDestination: () => 'https://public.example/snow.webp',
    });
    expect(result.source.match(/https:\/\/public\.example\/snow\.webp/gu)).toHaveLength(2);
  });

  it.each([
    '.a { background: url(./a.webp), URL("b.webp"), src(c/d.webp); }',
    '.a { background-image: image-set("a.webp" 1x, url(b.webp) 2x), -webkit-image-set("c.webp" 1x); }',
    '@namespace svg url(a.webp); :root { --hero: url("b.webp"); }',
    '@import url("a.webp"); .a { content: "url(b.webp)"; mask: image("c.webp"); }',
  ])('visits the destinations it inspects, in the same order: %s', (source) => {
    const visited: string[] = [];
    transformCssResourceReferences({
      source,
      transformDestination: (destination) => {
        visited.push(destination);
        return null;
      },
    });

    expect(visited).toEqual(
      inspectCssResourceReferences(source).references.map(({ destination }) => destination),
    );
  });

  it('refuses a malformed inline source map only when it inspects', () => {
    const source = '.hero { background: url(./snow.webp); }\n/*# sourceMappingURL=data:application/json;base32,x */';

    expect(() => inspectCssResourceReferences(source)).toThrow(expect.objectContaining({ code: 'CSS_PARSE_FAILED' }));
    expect(renameSnow(source).changed).toBe(true);
  });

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
    const source = '.private-source-marker { background: url(./snow.webp);';
    let error: unknown;
    try {
      renameSnow(source);
    } catch (caught) {
      error = caught;
    }
    expect(error).toMatchObject({
      code: 'CSS_PARSE_FAILED',
    });
    expect((error as Error).message).not.toContain('private-source-marker');
  });

  it.each([
    '.hero { background: u\\72l(https://evil.example/image.webp); }',
    '.hero { background: U\\000052L(https://evil.example/image.webp); }',
    '.hero { background: s\\72c(https://evil.example/image.webp); }',
    '.hero { background: image\\2dset("https://evil.example/image.webp" 1x); }',
    '@\\69mport "https://evil.example/theme.css";',
    '@i\\6d port "https://evil.example/theme.css";',
    '@im\\70ort "https://evil.example/theme.css";',
  ])('fails closed for escaped CSS identifiers: %s', (source) => {
    expect(() => inspectCssResourceReferences(source)).toThrow(expect.objectContaining({
      code: 'CSS_PARSE_FAILED',
    }));
    expect(() => renameSnow(source)).toThrow(expect.objectContaining({
      code: 'CSS_PARSE_FAILED',
    }));
  });

  it('inspects case-insensitive nested url functions but ignores comments and strings', () => {
    const inspection = inspectCssResourceReferences([
      '/* uRl(https://ignored.example/image.webp) */',
      '.hero {',
      '  content: "URL(https://ignored.example/image.webp)";',
      '  background: image-set(URL(./snow.webp) 1x, url("./snow@2x.webp") 2x);',
      '}',
    ].join('\n'));

    expect(inspection.references.map(({ destination }) => destination)).toEqual([
      './snow.webp',
      './snow@2x.webp',
    ]);
  });

  it('rewrites src(), image(), and image-set strings through the shared AST walk', () => {
    const result = renameSnow([
      '.hero {',
      '  mask: SRC("./snow.webp");',
      '  list-style-image: image("./snow.webp", black);',
      '  background: image-set("./snow.webp" 1x, url("./snow.webp") 2x);',
      '  border-image: -webkit-image-set("./snow.webp" 1x);',
      '}',
    ].join('\n'));

    expect(result.source).toContain('SRC("./portraits/snow.webp")');
    expect(result.source).toContain('image("./portraits/snow.webp", black)');
    expect(result.source).toContain(
      'image-set("./portraits/snow.webp" 1x, url("./portraits/snow.webp") 2x)',
    );
    expect(result.source).toContain(
      '-webkit-image-set("./portraits/snow.webp" 1x)',
    );
  });

  it('inspects external and empty src/image-set candidates for validation', () => {
    const inspection = inspectCssResourceReferences([
      '.hero {',
      '  mask: src(https://evil.example/a.webp);',
      '  background: image-set("https://evil.example/b.webp" 1x, "" 2x);',
      '  list-style-image: image("https://evil.example/c.webp", black);',
      '}',
    ].join('\n'));

    expect(inspection.references.map(({ destination }) => destination)).toEqual([
      'https://evil.example/a.webp',
      'https://evil.example/b.webp',
      '',
      'https://evil.example/c.webp',
    ]);
  });

  it.each([
    '.hero { content: "unterminated; }',
    '.hero { background: image("unterminated); }',
  ])('fails closed for unclosed declaration value nodes: %s', (source) => {
    expect(() => inspectCssResourceReferences(source)).toThrow(expect.objectContaining({
      code: 'CSS_PARSE_FAILED',
    }));
    expect(() => renameSnow(source)).toThrow(expect.objectContaining({
      code: 'CSS_PARSE_FAILED',
    }));
  });

  it('marks dynamic substitutions as unresolved outside custom-property storage', () => {
    const inspection = inspectCssResourceReferences([
      ':root {',
      '  --stored-image: url("./snow.webp");',
      '  --stored-alias: var(--stored-image);',
      '}',
      '.hero {',
      '  background: var(--stored-image);',
      '  mask: image-set(env(workshop-image) 1x);',
      '  content: attr(data-image url);',
      '}',
    ].join('\n'));

    expect(inspection.references.map(({ destination }) => destination)).toEqual([
      './snow.webp',
      null,
      null,
      null,
    ]);
  });

  it.each([
    '.hero { background: var(--image); }',
    '.hero { mask: image-set(env(workshop-image) 1x); }',
    '.hero { content: attr(data-image url); }',
    '.hero { color: var(--theme-color); }',
    '.hero { background: url(var(--image)); }',
  ])('fails closed when mutation encounters dynamic substitution: %s', (source) => {
    expect(() => renameSnow(source)).toThrow(expect.objectContaining({
      code: 'CSS_PARSE_FAILED',
    }));
  });

  it('wraps pathological value-parser depth in a stable domain error', () => {
    const source = `.hero { background: ${'image('.repeat(10_000)}none${')'.repeat(10_000)}; }`;

    expect(() => inspectCssResourceReferences(source)).toThrow(expect.objectContaining({
      code: 'CSS_PARSE_FAILED',
    }));
    expect(() => renameSnow(source)).toThrow(expect.objectContaining({
      code: 'CSS_PARSE_FAILED',
    }));
  });
});
