import { describe, expect, it } from 'vitest';

import {
  rewriteMarkdownResourceReferences,
  transformMarkdownResourceReferences,
} from './markdown';

const renameSnow = (source: string) => rewriteMarkdownResourceReferences({
  source,
  sourcePath: 'README.md',
  fromPath: 'assets/snow.webp',
  toPath: 'assets/portraits/snow.webp',
});

describe('Markdown resource references', () => {
  it('counts a definition shared by links and images once, not every citation', () => {
    const source = `${'[snow][portrait] ![snow][portrait]\n\n'.repeat(20)}[portrait]: ./assets/snow.webp\n`;
    const destination = `https://public.example/${'x'.repeat(100)}`;
    // Only the one definition is rewritten, so the output fits a budget of exactly its own size.
    const expectedSource = `${'[snow][portrait] ![snow][portrait]\n\n'.repeat(20)}[portrait]: ${destination}\n`;
    expect(transformMarkdownResourceReferences({
      source, transformDestination: () => destination, maxBytes: Buffer.byteLength(expectedSource),
    })).toEqual({ source: expectedSource, changed: true });
  });

  it('does not count synthetic URL prefixes of unchanged GFM autolinks', () => {
    const source = 'www.example.com a@example.com';
    expect(transformMarkdownResourceReferences({ source, transformDestination: () => null, maxBytes: Buffer.byteLength(source) }))
      .toEqual({ source, changed: false });
  });

  it('preserves long unsplittable prose verbatim', () => {
    const source = '*动作* 这是一段没有换行的世界书内容。'.repeat(100_000);
    expect(transformMarkdownResourceReferences({ source, transformDestination: () => 'unexpected' }))
      .toEqual({ source, changed: false });
  });

  it.each(['[link](./asset)', '<https://example.com>', 'www.example.com', 'a@example.com'])('still visits resource syntax in %s', (source) => {
    const destinations: string[] = [];
    transformMarkdownResourceReferences({ source, transformDestination(destination) {
      destinations.push(destination);
      return null;
    } });
    expect(destinations.length).toBeGreaterThan(0);
  });

  it('supports publication destinations through the shared AST transformer', () => {
    const result = transformMarkdownResourceReferences({
      source: '![snow](./assets/snow.webp)',
      transformDestination: () => 'https://public.example/snow.webp',
    });

    expect(result).toEqual({
      source: '![snow](https://public.example/snow.webp)\n',
      changed: true,
    });
  });

  it('rewrites inline links and images relative to the Markdown file', () => {
    const result = renameSnow([
      '# Character',
      '',
      '[portrait](./assets/snow.webp)',
      '',
      '![snow](assets/snow.webp "Portrait")',
    ].join('\n'));

    expect(result.changed).toBe(true);
    expect(result.source).toContain('[portrait](./assets/portraits/snow.webp)');
    expect(result.source).toContain('![snow](./assets/portraits/snow.webp "Portrait")');
  });

  it('rewrites only definitions reached by link or image reference nodes', () => {
    const result = renameSnow([
      '[portrait][hero]',
      '![portrait][]',
      '',
      '[hero]: ./assets/snow.webp "Main"',
      '[portrait]: assets/snow.webp',
      '[unused]: ./assets/snow.webp',
    ].join('\n'));

    expect(result.changed).toBe(true);
    expect(result.source).toContain('[hero]: ./assets/portraits/snow.webp "Main"');
    expect(result.source).toContain('[portrait]: ./assets/portraits/snow.webp');
    expect(result.source).toContain('[unused]: ./assets/snow.webp');
  });

  it('handles GFM table links and case-insensitive duplicate definitions deterministically', () => {
    const result = renameSnow([
      '| asset | preview |',
      '| --- | --- |',
      '| snow | [portrait][HERO] |',
      '',
      '[hero]: ./assets/snow.webp "First"',
      '[HERO]: ./assets/snow.webp "Duplicate"',
    ].join('\n'));

    expect(result.changed).toBe(true);
    expect(result.source).toContain('| snow  | [portrait][HERO] |');
    expect(result.source).toContain('[hero]: ./assets/portraits/snow.webp "First"');
    expect(result.source).toContain('[HERO]: ./assets/snow.webp "Duplicate"');
    expect(renameSnow(result.source)).toEqual({ source: result.source, changed: false });
  });

  it('clears matching destinations without deleting surrounding Markdown', () => {
    const result = rewriteMarkdownResourceReferences({
      source: 'Before [portrait](./assets/snow.webp) after\n\n![snow][hero]\n\n[hero]: ./assets/snow.webp',
      sourcePath: 'README.md',
      fromPath: 'assets/snow.webp',
      toPath: null,
    });

    expect(result.changed).toBe(true);
    expect(result.source).toContain('Before [portrait]() after');
    expect(result.source).toContain('![snow][hero]');
    expect(result.source).toMatch(/\[hero\]: (?:<>|$)/m);
  });

  it('leaves code, raw HTML, plain text, external URLs, and unsafe references unchanged', () => {
    const source = [
      '`![inline](./assets/snow.webp)`',
      '',
      '```md',
      '![fenced](./assets/snow.webp)',
      '```',
      '',
      '<img src="./assets/snow.webp">',
      '',
      './assets/snow.webp',
      '',
      '![external](https://cdn.example/snow.webp)',
      '',
      '![query](./assets/snow.webp?v=1)',
    ].join('\n');

    const result = renameSnow(source);

    expect(result).toEqual({ source, changed: false });
  });

  it('preserves code and raw HTML content while rewriting another AST destination', () => {
    const result = renameSnow([
      '![real](./assets/snow.webp)',
      '',
      '`![inline](./assets/snow.webp)`',
      '',
      '```md',
      '![fenced](./assets/snow.webp)',
      '```',
      '',
      '<img src="./assets/snow.webp">',
    ].join('\n'));

    expect(result.changed).toBe(true);
    expect(result.source).toContain('![real](./assets/portraits/snow.webp)');
    expect(result.source).toContain('`![inline](./assets/snow.webp)`');
    expect(result.source).toContain('![fenced](./assets/snow.webp)');
    expect(result.source).toContain('<img src="./assets/snow.webp">');
  });

  it('does not serialize the document when no destination matches', () => {
    const source = '* intentionally noncanonical formatting\n';
    const result = renameSnow(source);
    expect(result).toEqual({ source, changed: false });
  });
});
