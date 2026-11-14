/** @vitest-environment jsdom */

import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { render, screen } from '@testing-library/react';

import { isAllowedReadmeImageUrl } from './SafeMarkdown';
import { SafeReadme } from './SafeReadme';

const allowedImageUrl = 'https://assets.example/packages/snow.webp';

describe('SafeReadme', () => {
  it('keeps useful Markdown while dropping raw HTML and unlisted images', () => {
    const markup = renderToStaticMarkup(
      <SafeReadme
        source={'# Snow\n\n<script>alert(1)</script>\n\n[Docs](https://example.com)\n\n![portrait](https://example.com/x.webp)'}
        allowedImageUrls={[allowedImageUrl]}
      />,
    );

    expect(markup).toContain('<h2 id="readme-snow">Snow</h2>');
    expect(markup).not.toContain('<h1>');
    expect(markup).not.toContain('<script');
    expect(markup).not.toContain('<img');
    expect(markup).toContain('portrait');
    expect(markup).toContain('rel="noopener noreferrer"');
    expect(markup).toContain('target="_blank"');
    render(<div dangerouslySetInnerHTML={{ __html: markup }} />);
    expect(screen.getByRole('link')).toHaveAccessibleName(/Docs.*(window|tab)/u);
  });

  it('retains native ordered, nested, and task-list semantics', () => {
    const markup = renderToStaticMarkup(
      <SafeReadme
        source={'3. 第三步\n4. 第四步\n\n- 父项\n  - 嵌套项\n\n- [ ] 待办'}
        allowedImageUrls={[]}
      />,
    );

    expect(markup).toMatch(/<ol start="3">.*第三步.*第四步.*<\/ol>/su);
    expect(markup).toMatch(
      /<ul(?: [^>]*)?>.*父项.*<ul>.*嵌套项.*<\/ul>.*<\/ul>/su,
    );
    expect(markup).toMatch(
      /<ul[^>]*>.*<li[^>]*>.*<input[^>]*type="checkbox"[^>]*disabled=""[^>]*>.*待办.*<\/li>.*<\/ul>/su,
    );
  });

  it.each([
    ['HTTP', 'HTTP://example.com/docs'],
    ['HTTPS', 'HTTPS://example.com/docs'],
    ['protocol-relative', '//example.com/docs'],
  ])('treats an uppercase %s scheme as an external link', (_scheme, href) => {
    const markup = renderToStaticMarkup(
      <SafeReadme
        source={`[Docs](${href})`}
        allowedImageUrls={[]}
      />,
    );

    expect(markup).toContain(`href="${href}"`);
    expect(markup).toContain('target="_blank"');
    expect(markup).toContain('rel="noopener noreferrer"');
    render(<div dangerouslySetInnerHTML={{ __html: markup }} />);
    expect(screen.getByRole('link')).toHaveAccessibleName(/Docs.*(window|tab)/u);
  });

  it('creates stable unique targets for internal heading links', () => {
    const source = [
      '[跳到安装](#安装)',
      '',
      '[再次跳到安装][install]',
      '',
      '[install]: #安装',
      '',
      '## 安装',
      '',
      '## 安装',
      '',
      '## 安装-1',
      '',
      '[跳到 API](#api--usage)',
      '',
      '### API & **Usage**',
    ].join('\n');
    const markup = renderToStaticMarkup(
      <SafeReadme source={source} allowedImageUrls={[]} />,
    );
    expect(markup.match(
      /href="#readme-%E5%AE%89%E8%A3%85"/gu,
    )).toHaveLength(2);
    expect(markup).toContain('<h3 id="readme-安装">安装</h3>');
    expect(markup).toContain('<h3 id="readme-安装-1">安装</h3>');
    expect(markup).toContain('<h3 id="readme-安装-1-1">安装-1</h3>');
    expect(markup).toContain('href="#readme-api--usage"');
    expect(markup).toContain('<h4 id="readme-api--usage">');
    expect(new Set(
      [...markup.matchAll(/<h[2-6] id="([^"]+)"/gu)]
        .map((match) => match[1]),
    ).size).toBe(4);
  });

  it('normalizes decoded link fragments with the heading slug rules', () => {
    const source = [
      '[大小写与空格](#Hello-World)',
      '',
      '[引用式链接][hello]',
      '',
      '[hello]: #HELLO%20WORLD',
      '',
      '## Hello World',
      '',
      '## Hello World',
      '',
      '[第二个同名标题](#Hello-World-1)',
      '',
      '[标点](#API%20%26%20Usage%21)',
      '',
      '## API & Usage!',
    ].join('\n');
    const markup = renderToStaticMarkup(
      <SafeReadme source={source} allowedImageUrls={[]} />,
    );

    expect(markup.match(/href="#readme-hello-world"/gu)).toHaveLength(2);
    expect(markup).toContain('href="#readme-hello-world-1"');
    expect(markup).toContain('href="#readme-api--usage"');
    expect(markup).toContain('<h3 id="readme-hello-world">Hello World</h3>');
    expect(markup).toContain('<h3 id="readme-hello-world-1">Hello World</h3>');
    expect(markup).toContain('<h3 id="readme-api--usage">API &amp; Usage!</h3>');
  });

  it('drops fragment links whose percent encoding cannot be decoded', () => {
    const source = [
      '[无效直链](#Hello%2)',
      '',
      '[无效引用][broken]',
      '',
      '[broken]: #World%E0%A4%A',
      '',
      '## Hello World',
    ].join('\n');
    const markup = renderToStaticMarkup(
      <SafeReadme source={source} allowedImageUrls={[]} />,
    );

    expect(markup).toContain('无效直链');
    expect(markup).toContain('无效引用');
    expect(markup).not.toContain('<a');
    expect(markup).not.toContain('Hello%2');
    expect(markup).not.toContain('World%E0%A4%A');
    expect(markup).toContain('<h3 id="readme-hello-world">Hello World</h3>');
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
    expect(markup).toContain('other');
  });

  it('retains an allowed image while the body changes and removes it when permission changes', () => {
    const allowedImageUrls = [allowedImageUrl];
    const view = render(
      <SafeReadme
        source={`![portrait](${allowedImageUrl})\n\n# Initial notes`}
        allowedImageUrls={allowedImageUrls}
      />,
    );
    const image = screen.getByRole('img', { name: 'portrait' });
    const updatedSource = `![portrait](${allowedImageUrl})\n\n# Updated notes`;

    view.rerender(<SafeReadme source={updatedSource} allowedImageUrls={allowedImageUrls} />);

    expect(screen.getByRole('heading', { name: 'Updated notes' })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'portrait' })).toBe(image);

    view.rerender(<SafeReadme source={updatedSource} allowedImageUrls={[]} />);

    expect(screen.queryByRole('img', { name: 'portrait' })).not.toBeInTheDocument();
    expect(screen.getByRole('note')).toHaveTextContent('portrait');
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
