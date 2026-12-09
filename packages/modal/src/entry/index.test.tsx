/** @vitest-environment jsdom */

import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

import {
  ModalEntryLayout,
  type ModalEntryLayoutProps,
} from './index';

type TestImage = {
  url: string;
  label?: string;
  width?: number;
  height?: number;
};

/** One virtual clock per test; time moves only through `clock.advance`. */
const clock = installEffectTestClock();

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

function renderEntry(label: string, overrides: Partial<ModalEntryLayoutProps<TestImage>> = {}) {
  return render(
    <ModalEntryLayout
      ariaLabel={label}
      resetKey={label}
      onRequestClose={() => undefined}
      summary={<h1>{label}</h1>}
      media={mediaProp([{ url: 'https://assets.example/cover.webp' }])}
      {...overrides}
    >
      {overrides.children ?? <p>正文内容</p>}
    </ModalEntryLayout>,
    { wrapper: clock.Provider },
  );
}

function setViewportPreferences({
  mobile,
  reducedMotion = false,
}: {
  mobile: boolean;
  reducedMotion?: boolean;
}) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    matches: query.startsWith('(max-width:')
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

describe('ModalEntryLayout', () => {
  beforeEach(() => {
    setViewportPreferences({ mobile: true });
  });

  afterEach(() => {
  });

  it('exposes body content without cover controls when media is absent', () => {
    renderEntry('纯文本词条', {
      children: <a href="/body-link">正文内容</a>,
      media: undefined,
    });

    expect(screen.getByRole('dialog', { name: '纯文本词条' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '纯文本词条' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '正文内容' })).toHaveAttribute('href', '/body-link');
    expect(screen.queryByRole('button', { name: 'Read content' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('leaves claimed image swipes to ModalMedia and handles unclaimed vertical intent', async () => {
    renderEntry('手势词条', {
      media: mediaProp([
        { url: 'https://assets.example/a.webp', label: '第一张' },
        { url: 'https://assets.example/b.webp', label: '第二张' },
      ]),
    });

    const dialog = screen.getByRole('dialog', { name: '手势词条' });
    const previewTrigger = screen.getByRole('button', { name: 'Preview 第一张 at full size' });
    fireEvent.touchStart(previewTrigger, {
      touches: [{ clientX: 300, clientY: 220 }],
    });
    fireEvent.touchMove(previewTrigger, {
      touches: [{ clientX: 100, clientY: 224 }],
    });
    expect(screen.getByRole('button', { name: 'Read content' })).toBeInTheDocument();
    fireEvent.touchEnd(previewTrigger, {
      changedTouches: [{ clientX: 100, clientY: 224 }],
    });
    expect(screen.getByRole('img', { name: '第二张' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Read content' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Read content' }));
    expect(screen.queryByRole('button', { name: 'Read content' })).not.toBeInTheDocument();

    await clock.advance(1_000);
    fireEvent.touchStart(dialog, {
      touches: [{ clientX: 220, clientY: 220 }],
    });
    fireEvent.touchMove(dialog, {
      touches: [{ clientX: 220, clientY: 250 }],
    });
    expect(screen.getByRole('button', { name: 'Read content' })).toBeInTheDocument();
  });

  it('keeps the cover static on desktop viewports', () => {
    setViewportPreferences({ mobile: false });
    renderEntry('桌面词条');

    const dialog = screen.getByRole('dialog', { name: '桌面词条' });
    fireEvent.wheel(dialog, { deltaY: 120 });
    expect(screen.queryByRole('button', { name: 'Read content' })).not.toBeInTheDocument();
    expect(screen.getByText('正文内容')).toBeVisible();
  });

  it('reuses the cover lifecycle for desktop top media without changing desktop side media', async () => {
    setViewportPreferences({ mobile: false });
    renderEntry('桌面横图词条', {
      media: {
        ...mediaProp([{ url: 'https://assets.example/landscape.webp' }]),
        placement: 'top',
      },
      summary: ({ canRevealContent, revealContent }) => (
        <>
          <h1>桌面横图词条</h1>
          {canRevealContent ? (
            <button type="button" onClick={revealContent}>展开词条正文</button>
          ) : null}
        </>
      ),
      children: <a href="/desktop-body">桌面正文链接</a>,
    });

    const dialog = screen.getByRole('dialog', { name: '桌面横图词条' });
    expect(screen.queryByRole('link', { name: '桌面正文链接' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '展开词条正文' }));
    expect(screen.getByRole('link', { name: '桌面正文链接' })).toHaveAttribute('href', '/desktop-body');

    await clock.advance(1_000);
    expect(screen.getByRole('link', { name: '桌面正文链接' })).toBeInTheDocument();
    fireEvent.wheel(dialog, { deltaY: -20 });
    expect(screen.queryByRole('link', { name: '桌面正文链接' })).not.toBeInTheDocument();
  });

  it('keeps the hidden mobile body outside the modal tab order until collapse', () => {
    renderEntry('键盘词条', {
      children: <a href="/body-link">正文链接</a>,
    });

    const closeButton = screen.getByRole('button', { name: 'Close details' });
    const scrollCue = screen.getByRole('button', { name: 'Read content' });
    expect(screen.getByRole('dialog', { name: '键盘词条' }))
      .toHaveAttribute('aria-owns', scrollCue.id);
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
    renderEntry('摘要揭示词条', {
      mobileRevealInSummary: true,
      summary: ({ canRevealContent, revealContent }) => (
        <>
          <h1>摘要揭示词条</h1>
          {canRevealContent ? (
            <button type="button" onClick={revealContent}>展开词条正文</button>
          ) : null}
        </>
      ),
      children: <a href="/summary-body-link">摘要正文链接</a>,
    });

    const dialog = screen.getByRole('dialog', { name: '摘要揭示词条' });
    const reveal = screen.getByRole('button', { name: '展开词条正文' });
    expect(screen.queryByRole('button', { name: 'Read content' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '摘要正文链接' })).not.toBeInTheDocument();

    reveal.focus();
    fireEvent.click(reveal);

    expect(dialog).toHaveFocus();
    expect(screen.getByRole('link', { name: '摘要正文链接' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '展开词条正文' }))
      .not.toBeInTheDocument();
  });

  it('releases the transition guard immediately when reduced motion is requested', () => {
    setViewportPreferences({ mobile: true, reducedMotion: true });
    renderEntry('减弱动效词条');

    const dialog = screen.getByRole('dialog', { name: '减弱动效词条' });
    fireEvent.click(screen.getByRole('button', { name: 'Read content' }));
    expect(screen.queryByRole('button', { name: 'Read content' })).not.toBeInTheDocument();
    fireEvent.wheel(dialog, { deltaY: -20 });
    expect(screen.getByRole('button', { name: 'Read content' })).toBeInTheDocument();
  });

  it('exposes the detail action for the active viewport', () => {
    setViewportPreferences({ mobile: false });
    const { unmount } = renderEntry('桌面动作词条', {
      controls: ({ isMobileViewport }) => (isMobileViewport ? null : (
        <a href="/desktop-detail">详情链接</a>
      )),
      media: undefined,
    });

    expect(screen.getByRole('link', { name: '详情链接' }))
      .toHaveAttribute('href', '/desktop-detail');

    unmount();
    setViewportPreferences({ mobile: true });
    renderEntry('移动动作词条', {
      controls: ({ isMobileViewport }) => (isMobileViewport ? null : (
        <a href="/desktop-detail">详情链接</a>
      )),
      summary: ({ isMobileViewport }) => (
        <>
          <h1>移动动作词条</h1>
          {isMobileViewport ? <a href="/mobile-detail">详情链接</a> : null}
        </>
      ),
    });

    expect(screen.getByRole('link', { name: '详情链接' }))
      .toHaveAttribute('href', '/mobile-detail');
  });

  // Active-image geometry and SSR space reservation are covered in the browser
  // by e2e/modal-layout-parity.spec.ts, where the owning CSS actually runs.
});
