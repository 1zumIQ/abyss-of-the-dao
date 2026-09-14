/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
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
    matches: query === '(max-width: 40rem)' || query === '(max-width: 45rem)'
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
        resetKey="plain-entry"
        onRequestClose={() => undefined}
        summary={<h1>纯文本词条</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    expect(screen.getByRole('dialog', { name: '纯文本词条' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '纯文本词条' })).toBeInTheDocument();
    expect(screen.getByText('正文内容')).toBeInTheDocument();
    expect(screen.getByText('正文内容').closest('.c-modal-entry__body'))
      .not.toHaveAttribute('aria-hidden');
    expect(screen.getByRole('dialog', { name: '纯文本词条' }))
      .not.toHaveClass('c-modal-entry--cover-active');
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('activates the mobile cover choreography through the shared 45rem boundary', () => {
    window.matchMedia = vi.fn().mockImplementation((query: string) => ({
      matches: query === '(max-width: 45rem)',
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      onchange: null,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;

    render(
      <ModalEntryLayout
        ariaLabel="中等宽度词条"
        resetKey="medium-entry"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        summary={<h1>中等宽度词条</h1>}
      >
        <a href="/body-link">正文链接</a>
      </ModalEntryLayout>,
    );

    expect(screen.getByRole('button', { name: '阅读正文' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '正文链接' })).not.toBeInTheDocument();
  });

  it('progressively reaches the summary threshold before collapsing and expands from the top', () => {
    vi.useFakeTimers();
    render(
      <ModalEntryLayout
        ariaLabel="具图词条"
        resetKey="media-entry"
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
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
    fireEvent.wheel(dialog, { deltaY: -20 });
    expect(screen.getByRole('button', { name: '阅读正文' })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    fireEvent.click(screen.getByRole('button', { name: '阅读正文' }));
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
  });

  it('requires a new boundary input before returning from reading to the cover', () => {
    vi.useFakeTimers();
    render(
      <ModalEntryLayout
        ariaLabel="边界滚动词条"
        resetKey="boundary-scroll-entry"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        summary={<h1>边界滚动词条</h1>}
      >
        <p>足够长的正文内容</p>
      </ModalEntryLayout>,
    );

    const dialog = screen.getByRole('dialog', { name: '边界滚动词条' });
    const { content, summary } = getEntryGeometry('边界滚动词条');
    setElementLength(summary, 'offsetTop', 12);
    setElementLength(summary, 'offsetHeight', 120);

    fireEvent.click(screen.getByRole('button', { name: '阅读正文' }));
    act(() => {
      vi.advanceTimersByTime(1_000);
    });

    content.scrollTop = 120;
    fireEvent.touchStart(dialog, {
      touches: [{ clientX: 220, clientY: 220 }],
    });
    fireEvent.touchMove(dialog, {
      touches: [{ clientX: 220, clientY: 420 }],
    });
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
    fireEvent.touchEnd(dialog);

    fireEvent.wheel(dialog, { deltaY: -80 });
    content.scrollTop = 40;
    fireEvent.scroll(content);
    fireEvent.wheel(dialog, { deltaY: -80 });
    content.scrollTop = 0;
    fireEvent.scroll(content);
    fireEvent.wheel(dialog, { deltaY: -20 });
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(200);
    });

    fireEvent.wheel(dialog, { deltaY: 80 });
    content.scrollTop = 60;
    fireEvent.scroll(content);
    fireEvent.wheel(dialog, { deltaY: -80 });
    content.scrollTop = 0;
    fireEvent.scroll(content);
    fireEvent.wheel(dialog, { deltaY: -20 });
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(200);
    });
    fireEvent.wheel(dialog, { deltaY: -20 });
    expect(screen.getByRole('button', { name: '阅读正文' })).toBeInTheDocument();
  });

  it('collapses from wheel and touch intent when the expanded content cannot scroll', () => {
    vi.useFakeTimers();
    render(
      <ModalEntryLayout
        ariaLabel="无溢出词条"
        resetKey="non-scrollable-entry"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        summary={<h1>无溢出词条</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    const dialog = screen.getByRole('dialog', { name: '无溢出词条' });
    const { content, summary } = getEntryGeometry('无溢出词条');
    setElementLength(summary, 'offsetTop', 12);
    setElementLength(summary, 'offsetHeight', 120);
    setElementLength(content, 'clientHeight', 110);
    Object.defineProperty(content, 'scrollTop', {
      configurable: true,
      get: () => 0,
      set: () => undefined,
    });

    fireEvent.wheel(dialog, { deltaY: 10 });
    expect(screen.getByRole('button', { name: '阅读正文' })).toBeInTheDocument();
    fireEvent.wheel(dialog, { deltaY: 15 });
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    fireEvent.scroll(content);
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
    fireEvent.wheel(dialog, { deltaY: -20 });
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(screen.getByRole('button', { name: '阅读正文' })).toBeInTheDocument();

    fireEvent.touchStart(dialog, {
      touches: [{ clientX: 220, clientY: 260 }],
    });
    fireEvent.touchMove(dialog, {
      touches: [{ clientX: 220, clientY: 230 }],
    });
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
  });

  it('settles the compact anchor before the first paint without a transition-end jump', () => {
    vi.useFakeTimers();
    render(
      <ModalEntryLayout
        ariaLabel="稳定锚点"
        resetKey="stable-anchor-entry"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        summary={({ canRevealContent, revealContent }) => (
          <>
            <h1>稳定锚点</h1>
            {canRevealContent ? (
              <button type="button" onClick={revealContent}>展开词条正文</button>
            ) : null}
          </>
        )}
      >
        <a href="/body-link">正文链接</a>
      </ModalEntryLayout>,
    );

    const dialog = screen.getByRole('dialog', { name: '稳定锚点' });
    const { content, summary } = getEntryGeometry('稳定锚点');
    setElementLength(summary, 'offsetTop', 12);
    setElementLength(summary, 'offsetHeight', () => (
      screen.queryByRole('button', { name: '展开词条正文' }) ? 160 : 80
    ));
    setElementLength(content, 'clientHeight', 150);
    act(() => {
      vi.advanceTimersByTime(16);
    });

    fireEvent.wheel(dialog, { deltaY: 30 });
    expect(screen.queryByRole('button', { name: '展开词条正文' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '正文链接' })).toBeInTheDocument();

    const settledAnchor = summary.offsetTop + summary.offsetHeight;
    act(() => {
      vi.advanceTimersByTime(16);
    });
    expect(content.scrollTop).toBe(settledAnchor);

    const settledScrollTop = content.scrollTop;
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(content.scrollTop).toBe(settledScrollTop);
  });

  it('leaves claimed image swipes to ModalMedia and handles unclaimed vertical intent', () => {
    vi.useFakeTimers();
    render(
      <ModalEntryLayout
        ariaLabel="手势词条"
        resetKey="gesture-entry"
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
    fireEvent.touchEnd(dialog);

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    content.scrollTop = 1;
    fireEvent.touchStart(dialog, {
      touches: [{ clientX: 220, clientY: 220 }],
    });
    fireEvent.touchMove(dialog, {
      touches: [{ clientX: 220, clientY: 250 }],
    });
    expect(content.scrollTop).toBe(0);
    expect(screen.getByRole('button', { name: '阅读正文' })).toBeInTheDocument();
  });

  it('keeps the cover static on desktop viewports', () => {
    setViewportPreferences({ mobile: false });
    render(
      <ModalEntryLayout
        ariaLabel="桌面词条"
        resetKey="desktop-entry"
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

  it('reuses the cover lifecycle for desktop top media without changing desktop side media', () => {
    vi.useFakeTimers();
    setViewportPreferences({ mobile: false });
    render(
      <ModalEntryLayout
        ariaLabel="桌面横图词条"
        resetKey="desktop-top-entry"
        onRequestClose={() => undefined}
        media={{
          ...mediaProp([{ url: 'https://assets.example/landscape.webp' }]),
          placement: 'top',
        }}
        summary={({ canRevealContent, revealContent }) => (
          <>
            <h1>桌面横图词条</h1>
            {canRevealContent ? (
              <button type="button" onClick={revealContent}>展开词条正文</button>
            ) : null}
          </>
        )}
      >
        <a href="/desktop-body">桌面正文链接</a>
      </ModalEntryLayout>,
    );

    const dialog = screen.getByRole('dialog', { name: '桌面横图词条' });
    const { content, summary } = getEntryGeometry('桌面横图词条');
    setElementLength(summary, 'offsetTop', 12);
    setElementLength(summary, 'offsetHeight', 120);
    setElementLength(content, 'clientHeight', 110);

    expect(dialog).toHaveClass('c-modal-entry--cover-active');
    expect(screen.queryByRole('link', { name: '桌面正文链接' })).not.toBeInTheDocument();
    fireEvent.wheel(dialog, { deltaY: 30 });
    expect(dialog).toHaveClass('is-collapsed');
    expect(screen.getByRole('link', { name: '桌面正文链接' })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    content.scrollTop = 0;
    fireEvent.scroll(content);
    expect(dialog).toHaveClass('is-collapsed');
    fireEvent.wheel(dialog, { deltaY: -20 });
    expect(dialog).not.toHaveClass('is-collapsed');
    expect(screen.queryByRole('link', { name: '桌面正文链接' })).not.toBeInTheDocument();
  });

  it('keeps the hidden mobile body outside the modal tab order until collapse', () => {
    render(
      <ModalEntryLayout
        ariaLabel="键盘词条"
        resetKey="keyboard-entry"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        summary={<h1>键盘词条</h1>}
      >
        <a href="/body-link">正文链接</a>
      </ModalEntryLayout>,
    );

    const closeButton = screen.getByRole('button', { name: '关闭详情' });
    const scrollCue = screen.getByRole('button', { name: '阅读正文' });
    const dialog = screen.getByRole('dialog', { name: '键盘词条' });
    expect(dialog).not.toContainElement(scrollCue);
    expect(dialog.parentElement).toContainElement(scrollCue);
    expect(dialog).toHaveAttribute('aria-owns', scrollCue.id);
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

  it('lets a mobile summary own the sole explicit reveal action', () => {
    render(
      <ModalEntryLayout
        ariaLabel="摘要揭示词条"
        resetKey="summary-reveal-entry"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        mobileRevealInSummary
        summary={({ canRevealContent, revealContent }) => (
          <>
            <h1>摘要揭示词条</h1>
            {canRevealContent ? (
              <button type="button" onClick={revealContent}>展开词条正文</button>
            ) : null}
          </>
        )}
      >
        <a href="/summary-body-link">摘要正文链接</a>
      </ModalEntryLayout>,
    );

    const dialog = screen.getByRole('dialog', { name: '摘要揭示词条' });
    const reveal = screen.getByRole('button', { name: '展开词条正文' });
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '摘要正文链接' })).not.toBeInTheDocument();

    reveal.focus();
    fireEvent.click(reveal);

    expect(dialog).toHaveFocus();
    expect(screen.getByRole('link', { name: '摘要正文链接' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '展开词条正文' }))
      .not.toBeInTheDocument();
  });

  it('releases the transition guard immediately when reduced motion is requested', () => {
    vi.useFakeTimers();
    setViewportPreferences({ mobile: true, reducedMotion: true });
    render(
      <ModalEntryLayout
        ariaLabel="减弱动效词条"
        resetKey="reduced-motion-entry"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        summary={<h1>减弱动效词条</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    const dialog = screen.getByRole('dialog', { name: '减弱动效词条' });
    const { content, summary } = getEntryGeometry('减弱动效词条');
    setElementLength(summary, 'offsetHeight', 120);
    fireEvent.click(screen.getByRole('button', { name: '阅读正文' }));

    content.scrollTop = 0;
    fireEvent.scroll(content);
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
    fireEvent.wheel(dialog, { deltaY: -20 });
    expect(screen.getByRole('button', { name: '阅读正文' })).toBeInTheDocument();
  });

  it('preserves expanded or compact intent and re-anchors after the active image changes', () => {
    vi.useFakeTimers();
    render(
      <ModalEntryLayout
        ariaLabel="切图锚点"
        resetKey="media-anchor-entry"
        onRequestClose={() => undefined}
        media={mediaProp([
          { url: 'https://assets.example/a.webp', label: '第一张' },
          { url: 'https://assets.example/b.webp', label: '第二张' },
        ])}
        summary={<h1>切图锚点</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    const dialog = screen.getByRole('dialog', { name: '切图锚点' });
    const { content, summary } = getEntryGeometry('切图锚点');
    setElementLength(summary, 'offsetTop', 12);
    let summaryHeight = 120;
    setElementLength(summary, 'offsetHeight', () => summaryHeight);
    setElementLength(content, 'clientHeight', 110);

    fireEvent.wheel(dialog, { deltaY: 10 });
    expect(content.scrollTop).toBe(10);
    fireEvent.click(screen.getByRole('button', { name: '下一张图片' }));
    act(() => {
      vi.runOnlyPendingTimers();
    });
    expect(content.scrollTop).toBe(0);
    expect(screen.getByRole('button', { name: '阅读正文' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '阅读正文' }));
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    summaryHeight = 80;
    content.scrollTop = 180;
    fireEvent.click(screen.getByRole('button', { name: '上一张图片' }));
    act(() => {
      vi.runOnlyPendingTimers();
    });
    expect(content.scrollTop).toBe(92);
    expect(screen.queryByRole('button', { name: '阅读正文' })).not.toBeInTheDocument();
  });

  it('lets frame controls join the shared controls row on desktop while the summary keeps them on mobile', () => {
    setViewportPreferences({ mobile: false });
    const { unmount } = render(
      <ModalEntryLayout
        ariaLabel="桌面动作词条"
        resetKey="desktop-actions-entry"
        onRequestClose={() => undefined}
        controls={({ isMobileViewport }) => (isMobileViewport ? null : (
          <a href="/desktop-detail">详情链接</a>
        ))}
        summary={<h1>桌面动作词条</h1>}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    const controls = document.querySelector('.c-modal-frame__controls');
    expect(controls).not.toBeNull();
    expect(within(controls as HTMLElement).getByRole('link', { name: '详情链接' }))
      .toHaveAttribute('href', '/desktop-detail');

    unmount();
    setViewportPreferences({ mobile: true });
    render(
      <ModalEntryLayout
        ariaLabel="移动动作词条"
        resetKey="mobile-actions-entry"
        onRequestClose={() => undefined}
        media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
        controls={({ isMobileViewport }) => (isMobileViewport ? null : (
          <a href="/desktop-detail">详情链接</a>
        ))}
        summary={({ isMobileViewport }) => (
          <>
            <h1>移动动作词条</h1>
            {isMobileViewport ? <a href="/mobile-detail">详情链接</a> : null}
          </>
        )}
      >
        <p>正文内容</p>
      </ModalEntryLayout>,
    );

    const mobileSummary = screen.getByRole('heading', { name: '移动动作词条' }).parentElement;
    expect(within(mobileSummary as HTMLElement).getByRole('link', { name: '详情链接' }))
      .toHaveAttribute('href', '/mobile-detail');
    expect(within(document.querySelector('.c-modal-frame__controls') as HTMLElement)
      .queryByRole('link', { name: '详情链接' })).not.toBeInTheDocument();
  });

  // Active-image geometry and SSR space reservation are covered in the browser
  // by e2e/modal-layout-parity.spec.ts, where the owning CSS actually runs.
});
