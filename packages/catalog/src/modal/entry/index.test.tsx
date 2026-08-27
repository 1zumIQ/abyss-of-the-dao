/** @vitest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  ModalEntryLayout,
} from './index';

type TestImage = {
  url: string;
  label?: string;
  width?: number;
  height?: number;
};

function renderImage({ image, alt, className }: {
  image: TestImage;
  alt: string;
  className: string;
}) {
  return <img src={image.url} alt={alt} className={className} />;
}

function mediaProp(images: readonly TestImage[]) {
  return {
    label: '测试词条',
    groups: [{ id: 'images', label: '图片', images }],
    renderImage,
    fallback: <span role="img" aria-label="图片不可用">测</span>,
  };
}

function setViewportPreferences({
  mobile,
  reducedMotion = false,
}: {
  mobile: boolean;
  reducedMotion?: boolean;
}) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query === '(max-width: 40rem)'
      ? mobile
      : query === '(prefers-reduced-motion: reduce)' && reducedMotion,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    onchange: null,
    dispatchEvent: () => false,
  })) as unknown as typeof window.matchMedia;
}

function getEntryGeometry(headingName: string) {
  const summary = screen.getByRole('heading', { name: headingName }).parentElement;
  const content = summary?.parentElement;
  if (!(summary instanceof HTMLDivElement) || !(content instanceof HTMLDivElement)) {
    throw new Error('Expected entry summary and content elements');
  }
  return { content, summary };
}

function setElementLength(
  element: HTMLElement,
  property: 'clientHeight' | 'offsetHeight' | 'offsetTop',
  value: number | (() => number),
) {
  Object.defineProperty(element, property, {
    configurable: true,
    get: typeof value === 'function' ? value : () => value,
  });
}

describe('ModalEntryLayout', () => {
  beforeEach(() => {
    setViewportPreferences({ mobile: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('falls back to a single-column reading layout without media', () => {
    render(
      <ModalEntryLayout
        ariaLabel="纯文本词条"
        onRequestClose={() => undefined}
        summary={<h1>纯文本词条</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    expect(screen.getByRole('dialog', { name: '纯文本词条' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '纯文本词条' })).toBeInTheDocument();
    expect(screen.getByText('正文内容')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('progressively reaches the summary threshold before collapsing and expands from the top', () => {
    vi.useFakeTimers();
    render(
      <ModalEntryLayout
        ariaLabel="具图词条"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        summary={<h1>具图词条</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    const dialog = screen.getByRole('dialog', { name: '具图词条' });
    const { content, summary } = getEntryGeometry('具图词条');
    setElementLength(summary, 'offsetTop', 12);
    setElementLength(summary, 'offsetHeight', 120);
    setElementLength(content, 'clientHeight', 110);

    fireEvent.wheel(dialog, { deltaY: 10 });
    expect(content.scrollTop).toBe(10);
    expect(screen.getByRole('button', { name: '阅读正文' })).toBeInTheDocument();

    fireEvent.wheel(dialog, { deltaY: 15 });
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();

    // The transition guard ignores immediate reversal while the cover animates.
    fireEvent.wheel(dialog, { deltaY: -120 });
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    content.scrollTop = 0;
    fireEvent.scroll(content);
    expect(screen.getByRole('button', { name: '阅读正文' })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    fireEvent.click(screen.getByRole('button', { name: '阅读正文' }));
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
  });

  it('re-measures the summary anchor after the cover collapse transition', () => {
    vi.useFakeTimers();
    render(
      <ModalEntryLayout
        ariaLabel="重测锚点"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        summary={<h1>重测锚点</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    const dialog = screen.getByRole('dialog', { name: '重测锚点' });
    const { content, summary } = getEntryGeometry('重测锚点');
    setElementLength(summary, 'offsetTop', 12);
    setElementLength(
      summary,
      'offsetHeight',
      () => (dialog.classList.contains('is-collapsed') ? 80 : 160),
    );

    fireEvent.click(screen.getByRole('button', { name: '阅读正文' }));
    expect(content.scrollTop).toBe(172);

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(content.scrollTop).toBe(92);
  });

  it('leaves claimed image swipes to ModalMedia and handles unclaimed vertical intent', () => {
    vi.useFakeTimers();
    render(
      <ModalEntryLayout
        ariaLabel="手势词条"
        onRequestClose={() => undefined}
        media={mediaProp([
          { url: 'https://assets.example/a.webp', label: '第一张' },
          { url: 'https://assets.example/b.webp', label: '第二张' },
        ])}
        summary={<h1>手势词条</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    const dialog = screen.getByRole('dialog', { name: '手势词条' });
    const previewTrigger = screen.getByRole('button', { name: '预览 第一张 大图' });
    const { content, summary } = getEntryGeometry('手势词条');
    setElementLength(summary, 'offsetTop', 12);
    setElementLength(summary, 'offsetHeight', 120);
    setElementLength(content, 'clientHeight', 110);

    fireEvent.touchStart(previewTrigger, {
      touches: [{ clientX: 300, clientY: 220 }],
    });
    fireEvent.touchMove(previewTrigger, {
      touches: [{ clientX: 100, clientY: 224 }],
    });
    expect(screen.getByRole('button', { name: '阅读正文' })).toBeInTheDocument();
    fireEvent.touchEnd(previewTrigger, {
      changedTouches: [{ clientX: 100, clientY: 224 }],
    });

    fireEvent.touchStart(dialog, {
      touches: [{ clientX: 220, clientY: 260 }],
    });
    fireEvent.touchMove(dialog, {
      touches: [{ clientX: 220, clientY: 230 }],
    });
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
  });

  it('keeps the cover static on desktop viewports', () => {
    setViewportPreferences({ mobile: false });
    render(
      <ModalEntryLayout
        ariaLabel="桌面词条"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        summary={<h1>桌面词条</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    const dialog = screen.getByRole('dialog', { name: '桌面词条' });
    fireEvent.wheel(dialog, { deltaY: 120 });
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
    expect(screen.getByText('正文内容')).toBeVisible();
  });

  it('keeps the hidden mobile body outside the modal tab order until collapse', () => {
    render(
      <ModalEntryLayout
        ariaLabel="键盘词条"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        summary={<h1>键盘词条</h1>}
      >
        <a href="/body-link">正文链接</a>
      </ModalEntryLayout>,
    );

    const closeButton = screen.getByRole('button', { name: '关闭详情' });
    const scrollCue = screen.getByRole('button', { name: '阅读正文' });
    expect(screen.queryByRole('link', { name: '正文链接' })).not.toBeInTheDocument();

    scrollCue.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(closeButton).toHaveFocus();

    fireEvent.click(scrollCue);
    const bodyLink = screen.getByRole('link', { name: '正文链接' });
    bodyLink.focus();
    fireEvent.keyDown(document, { key: 'Tab' });
    expect(closeButton).toHaveFocus();
  });

  it('does not retain the transition guard when reduced motion is requested', () => {
    vi.useFakeTimers();
    setViewportPreferences({ mobile: true, reducedMotion: true });
    render(
      <ModalEntryLayout
        ariaLabel="减弱动效词条"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        summary={<h1>减弱动效词条</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    const { content, summary } = getEntryGeometry('减弱动效词条');
    setElementLength(summary, 'offsetHeight', 120);
    fireEvent.click(screen.getByRole('button', { name: '阅读正文' }));

    act(() => {
      vi.advanceTimersByTime(0);
    });
    content.scrollTop = 0;
    fireEvent.scroll(content);
    expect(screen.getByRole('button', { name: '阅读正文' })).toBeInTheDocument();
  });

  it('tracks the active image aspect as a dialog styling variable', () => {
    render(
      <ModalEntryLayout
        ariaLabel="多图词条"
        onRequestClose={() => undefined}
        media={mediaProp([
          { url: 'https://assets.example/a.webp', label: '竖图', width: 800, height: 1600 },
          { url: 'https://assets.example/b.webp', label: '横图', width: 1600, height: 800 },
        ])}
        summary={<h1>多图词条</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    const dialog = screen.getByRole('dialog', { name: '多图词条' });
    expect(dialog.style.getPropertyValue('--modal-entry-image-aspect')).toBe('0.5');

    fireEvent.click(screen.getByRole('button', { name: '下一张图片' }));
    expect(dialog.style.getPropertyValue('--modal-entry-image-aspect')).toBe('2');
  });

  it('uses known first-image dimensions in the server-rendered layout', () => {
    const html = renderToStaticMarkup(
      <ModalEntryLayout
        ariaLabel="首屏比例"
        onRequestClose={() => undefined}
        media={mediaProp([
          { url: 'https://assets.example/portrait.webp', width: 800, height: 1600 },
        ])}
        summary={<h1>首屏比例</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );
    const host = document.createElement('div');
    host.innerHTML = html;

    const dialog = host.querySelector<HTMLElement>('[role="dialog"]');
    expect(dialog?.style.getPropertyValue('--modal-entry-image-aspect')).toBe('0.5');
  });
});
