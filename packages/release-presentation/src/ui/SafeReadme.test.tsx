/** @vitest-environment jsdom */

import { render, screen, within } from '@testing-library/react';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { describe, expect, it } from 'vitest';

import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';

import { isAllowedReadmeImageUrl } from './SafeMarkdown';
import { SafeReadme } from './SafeReadme';

const t = (key: keyof typeof releasePresentationMessages.en, parameters?: MessageParameters) =>
  translate(releasePresentationMessages, 'en', key, parameters);

const allowedImageUrl = 'https://assets.example/packages/snow.webp';

function renderReadme(source: string, allowedImageUrls: readonly string[] = []) {
  return render(<SafeReadme source={source} allowedImageUrls={allowedImageUrls} />);
}

/** The fragment ids of the headings at one level, in reading order. */
function headingIds(level: number) {
  return screen.getAllByRole('heading', { level }).map((heading) => heading.id);
}

describe('SafeReadme', () => {
  describe('Markdown', () => {
    it('demotes headings below the page heading and gives them fragment ids', () => {
      renderReadme('# Snow');

      expect(screen.getByRole('heading', { level: 2, name: 'Snow' })).toHaveAttribute('id', 'readme-snow');
      expect(screen.queryByRole('heading', { level: 1 })).not.toBeInTheDocument();
    });

    it('drops raw HTML', () => {
      const { container } = renderReadme('Before\n\n<script>alert(1)</script>\n\nAfter');

      expect(screen.getByText('After')).toBeInTheDocument();
      // Scripts have no accessible role; the element itself is what must be absent.
      expect(container.querySelector('script')).toBeNull();
      expect(screen.queryByText(/alert\(1\)/u)).not.toBeInTheDocument();
    });

    it('replaces an unlisted image with a note naming it', () => {
      renderReadme('![portrait](https://example.com/x.webp)', [allowedImageUrl]);

      expect(screen.queryByRole('img')).not.toBeInTheDocument();
      expect(screen.getByRole('note')).toHaveTextContent(t('image_value', { value1: 'portrait' }));
    });

    it('retains native ordered-list numbering', () => {
      renderReadme('3. 第三步\n4. 第四步');

      const list = screen.getByRole('list');
      expect(list).toHaveAttribute('start', '3');
      expect(within(list).getAllByRole('listitem').map((item) => item.textContent)).toEqual(['第三步', '第四步']);
    });

    it('retains nested lists', () => {
      renderReadme('- 父项\n  - 嵌套项');

      const [outer, inner] = screen.getAllByRole('list');
      expect(outer).toContainElement(inner ?? null);
      expect(within(inner!).getByRole('listitem')).toHaveTextContent('嵌套项');
    });

    it('renders task-list items as read-only checkboxes', () => {
      renderReadme('- [ ] 待办');

      const item = within(screen.getByRole('list')).getByRole('listitem');
      expect(item).toHaveTextContent('待办');
      expect(within(item).getByRole('checkbox')).toBeDisabled();
      expect(within(item).getByRole('checkbox')).not.toBeChecked();
    });

    it('enforces the AST node budget before React renders adversarial Markdown', () => {
      const paragraphCount = 3_000;
      renderReadme('paragraph\n\n'.repeat(paragraphCount));
      const renderedParagraphs = screen.getAllByText('paragraph').length;

      // root + (paragraph + text) leaves room for no more than 1,000 blocks.
      expect(renderedParagraphs).toBeGreaterThan(0);
      expect(renderedParagraphs).toBeLessThanOrEqual(1_000);
    });
  });

  describe('links', () => {
    it.each([
      ['a lowercase HTTPS', 'https://example.com/docs'],
      ['an uppercase HTTP', 'HTTP://example.com/docs'],
      ['an uppercase HTTPS', 'HTTPS://example.com/docs'],
      ['a protocol-relative', '//example.com/docs'],
    ])('opens %s link in a new window and says so', (_scheme, href) => {
      renderReadme(`[Docs](${href})`);

      const link = screen.getByRole('link', { name: `Docs${t('opens_in_a_new_window')}` });
      expect(link).toHaveAttribute('href', href);
      expect(link).toHaveAttribute('target', '_blank');
      expect(link).toHaveAttribute('rel', 'noopener noreferrer');
    });

    it('points inline and reference links at the same heading target', () => {
      renderReadme('[跳到安装](#安装)\n\n[再次跳到安装][install]\n\n[install]: #安装\n\n## 安装');

      expect(screen.getByRole('link', { name: '跳到安装' })).toHaveAttribute('href', '#readme-%E5%AE%89%E8%A3%85');
      expect(screen.getByRole('link', { name: '再次跳到安装' })).toHaveAttribute('href', '#readme-%E5%AE%89%E8%A3%85');
      expect(headingIds(3)).toEqual(['readme-安装']);
    });

    it('gives repeated and colliding headings unique ids', () => {
      renderReadme('## 安装\n\n## 安装\n\n## 安装-1');

      expect(headingIds(3)).toEqual(['readme-安装', 'readme-安装-1', 'readme-安装-1-1']);
    });

    it('slugs headings with punctuation and emphasis the way links name them', () => {
      renderReadme('[跳到 API](#api--usage)\n\n### API & **Usage**');

      expect(screen.getByRole('link', { name: '跳到 API' })).toHaveAttribute('href', '#readme-api--usage');
      expect(headingIds(4)).toEqual(['readme-api--usage']);
    });

    it('normalizes decoded link fragments with the heading slug rules', () => {
      renderReadme([
        '[大小写与空格](#Hello-World)',
        '[引用式链接][hello]',
        '[hello]: #HELLO%20WORLD',
        '## Hello World',
        '## Hello World',
        '[第二个同名标题](#Hello-World-1)',
        '[标点](#API%20%26%20Usage%21)',
        '## API & Usage!',
      ].join('\n\n'));

      expect(screen.getByRole('link', { name: '大小写与空格' })).toHaveAttribute('href', '#readme-hello-world');
      expect(screen.getByRole('link', { name: '引用式链接' })).toHaveAttribute('href', '#readme-hello-world');
      expect(screen.getByRole('link', { name: '第二个同名标题' })).toHaveAttribute('href', '#readme-hello-world-1');
      expect(screen.getByRole('link', { name: '标点' })).toHaveAttribute('href', '#readme-api--usage');
      expect(headingIds(3)).toEqual(['readme-hello-world', 'readme-hello-world-1', 'readme-api--usage']);
    });

    it('drops fragment links whose percent encoding cannot be decoded', () => {
      renderReadme('[无效直链](#Hello%2)\n\n[无效引用][broken]\n\n[broken]: #World%E0%A4%A\n\n## Hello World');

      expect(screen.getByText('无效直链')).toBeInTheDocument();
      expect(screen.getByText('无效引用')).toBeInTheDocument();
      expect(screen.queryByRole('link')).not.toBeInTheDocument();
      expect(screen.queryByText(/Hello%2|World%E0%A4%A/u)).not.toBeInTheDocument();
      expect(headingIds(3)).toEqual(['readme-hello-world']);
    });
  });

  describe('images', () => {
    it('renders an exact current-release asset URL lazily and without a referrer', () => {
      renderReadme(`![trusted](${allowedImageUrl})`, [allowedImageUrl]);

      const image = screen.getByRole('img', { name: 'trusted' });
      expect(image).toHaveAttribute('src', allowedImageUrl);
      expect(image).toHaveAttribute('loading', 'lazy');
      expect(image).toHaveAttribute('referrerPolicy', 'no-referrer');
    });

    it('drops a raw HTML image even when its URL is allowed', () => {
      renderReadme(`<img src="${allowedImageUrl}" alt="raw">`, [allowedImageUrl]);

      expect(screen.queryByRole('img')).not.toBeInTheDocument();
    });

    it('replaces an image from another release with a note', () => {
      renderReadme('![other](https://assets.example/packages/other.webp)', [allowedImageUrl]);

      expect(screen.queryByRole('img')).not.toBeInTheDocument();
      expect(screen.getByRole('note')).toHaveTextContent(t('image_value', { value1: 'other' }));
    });

    it('keeps an allowed image element while the body around it changes', () => {
      const allowedImageUrls = [allowedImageUrl];
      const view = render(
        <SafeReadme source={`![portrait](${allowedImageUrl})\n\n# Initial notes`} allowedImageUrls={allowedImageUrls} />,
      );
      const image = screen.getByRole('img', { name: 'portrait' });

      view.rerender(
        <SafeReadme source={`![portrait](${allowedImageUrl})\n\n# Updated notes`} allowedImageUrls={allowedImageUrls} />,
      );

      expect(screen.getByRole('heading', { name: 'Updated notes' })).toBeInTheDocument();
      expect(screen.getByRole('img', { name: 'portrait' })).toBe(image);
    });

    it('replaces an image with a note when its permission is withdrawn', () => {
      const source = `![portrait](${allowedImageUrl})`;
      const view = render(<SafeReadme source={source} allowedImageUrls={[allowedImageUrl]} />);

      view.rerender(<SafeReadme source={source} allowedImageUrls={[]} />);

      expect(screen.queryByRole('img', { name: 'portrait' })).not.toBeInTheDocument();
      expect(screen.getByRole('note')).toHaveTextContent(t('image_value', { value1: 'portrait' }));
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
  });
});
