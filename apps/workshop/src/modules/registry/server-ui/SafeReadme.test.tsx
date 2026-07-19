import { describe, expect, it } from '@jest/globals';
import { renderToStaticMarkup } from 'react-dom/server';

import { isAllowedReadmeImageUrl, SafeReadme } from './SafeReadme';

const allowedImageUrl = 'https://assets.example/packages/snow.webp';

describe('SafeReadme', () => {
  it('keeps useful Markdown while dropping raw HTML and unlisted images', () => {
    const markup = renderToStaticMarkup(
      <SafeReadme
        source={'# Snow\n\n<script>alert(1)</script>\n\n[Docs](https://example.com)\n\n![portrait](https://example.com/x.webp)'}
        allowedImageUrls={[allowedImageUrl]}
      />,
    );

    expect(markup).toContain('<h3>Snow</h3>');
    expect(markup).not.toContain('<h1>');
    expect(markup).not.toContain('<script');
    expect(markup).not.toContain('<img');
    expect(markup).toContain('图片：portrait');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).toContain('target="_blank"');
  });

  it('renders only an exact current-release asset URL', () => {
    const markup = renderToStaticMarkup(
      <SafeReadme
        source={`![trusted](${allowedImageUrl})\n\n<img src="${allowedImageUrl}" alt="raw">\n\n![other](https://assets.example/packages/other.webp)`}
        allowedImageUrls={[allowedImageUrl]}
      />,
    );

    expect(markup).toContain(`<img src="${allowedImageUrl}"`);
    expect(markup.match(/<img /gu)).toHaveLength(1);
    expect(markup).toContain('alt="trusted"');
    expect(markup).not.toContain('alt="raw"');
    expect(markup).toContain('loading="lazy"');
    expect(markup).toContain('referrerPolicy="no-referrer"');
    expect(markup).not.toContain('src="https://assets.example/packages/other.webp"');
    expect(markup).toContain('图片：other');
  });

  it.each([
    ['external URL', 'https://external.example/packages/snow.webp'],
    ['same-origin unlisted URL', 'https://assets.example/packages/other.webp'],
  ])('rejects an unlisted %s', (_label, source) => {
    expect(isAllowedReadmeImageUrl(source, new Set([allowedImageUrl]))).toBe(false);
  });

  it.each([
    ['relative URL', './packages/snow.webp'],
    ['protocol-relative URL', '//assets.example/packages/snow.webp'],
    ['data URL', 'data:image/webp;base64,AAAA'],
    ['credentialed URL', 'https://user:pass@assets.example/packages/snow.webp'],
    ['URL with a query', `${allowedImageUrl}?download=1`],
    ['URL with a fragment', `${allowedImageUrl}#preview`],
    ['noncanonical host', 'https://ASSETS.example/packages/snow.webp'],
    ['noncanonical default port', 'https://assets.example:443/packages/snow.webp'],
  ])('rejects an unsafe %s even if it appears in the allow-set', (_label, source) => {
    expect(isAllowedReadmeImageUrl(source, new Set([source]))).toBe(false);
  });

  it('fails closed when the allow-set itself contains a noncanonical URL', () => {
    const noncanonical = 'https://assets.example:443/packages/snow.webp';

    expect(isAllowedReadmeImageUrl(noncanonical, new Set([noncanonical]))).toBe(false);
  });

  it('enforces the AST node budget before React renders adversarial Markdown', () => {
    const paragraphCount = 3_000;
    const markup = renderToStaticMarkup(
      <SafeReadme
        source={'paragraph\n\n'.repeat(paragraphCount)}
        allowedImageUrls={[]}
      />,
    );
    const renderedParagraphs = markup.match(/<p(?:>| )/gu)?.length ?? 0;

    expect(renderedParagraphs).toBeGreaterThan(0);
    expect(renderedParagraphs).toBeLessThan(paragraphCount);
    // root + (paragraph + text) leaves room for no more than 1,000 blocks.
    expect(renderedParagraphs).toBeLessThanOrEqual(1_000);
  });
});
