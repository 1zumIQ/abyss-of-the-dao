import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ModalFrame } from '@daoyuan/catalog/modal/frame';
import { ModalMedia, type ModalMediaRenderRequest } from './index';

type TestImage = { url: string; label: string };

const groups = [{
  id: 'images',
  label: '图片',
  images: [
    { url: 'https://assets.example/one.webp', label: '第一张' },
    { url: 'https://assets.example/two.webp', label: '第二张' },
  ],
}] as const;

function renderImage(request: ModalMediaRenderRequest<TestImage>) {
  return (
    <img
      src={request.image.url}
      alt={request.alt}
      className={request.className}
      style={request.style}
      draggable={request.draggable}
      onLoad={() => {
        request.onPresentationReady();
        request.onLoad();
      }}
      onError={request.onError}
      onMouseDown={request.onMouseDown}
      onMouseMove={request.onMouseMove}
      onMouseUp={request.onMouseUp}
      onTouchStart={request.onTouchStart}
      onTouchMove={request.onTouchMove}
      onTouchEnd={request.onTouchEnd}
    />
  );
}

function renderMedia(onRequestClose = vi.fn()) {
  return render(
    <ModalFrame ariaLabel="云海访客" onRequestClose={onRequestClose}>
      <ModalMedia
        label="云海访客"
        groups={groups}
        renderImage={renderImage}
        fallback={<span role="img" aria-label="云海访客图片不可用">云海</span>}
      />
    </ModalFrame>,
  );
}

describe('ModalMedia', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('switches images with controls, arrow keys, and horizontal touch gestures', () => {
    renderMedia();
    expect(screen.getByRole('img', { name: '第一张' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '下一张图片' }));
    expect(screen.getByRole('img', { name: '第二张' })).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('button', { name: '预览 第二张 大图' }), {
      key: 'ArrowLeft',
    });
    expect(screen.getByRole('img', { name: '第一张' })).toBeInTheDocument();

    const trigger = screen.getByRole('button', { name: '预览 第一张 大图' });
    fireEvent.touchStart(trigger, { touches: [{ clientX: 120, clientY: 20 }] });
    fireEvent.touchEnd(trigger, { changedTouches: [{ clientX: 20, clientY: 24 }] });
    expect(screen.getByRole('img', { name: '第二张' })).toBeInTheDocument();
  });

  it('falls back only the failed active image', () => {
    renderMedia();
    fireEvent.error(screen.getByRole('img', { name: '第一张' }));
    expect(screen.getByRole('img', { name: '云海访客图片不可用' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '下一张图片' }));
    expect(screen.getByRole('img', { name: '第二张' })).toBeInTheDocument();
  });

  it('keeps the preview open until a close action is requested', () => {
    vi.useFakeTimers();
    try {
      renderMedia();
      fireEvent.click(screen.getByRole('button', { name: '预览 第一张 大图' }));

      act(() => vi.runOnlyPendingTimers());
      expect(screen.getByRole('dialog', { name: '第一张 图片预览' })).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '关闭预览' }));
      act(() => vi.runOnlyPendingTimers());
      expect(screen.queryByRole('dialog', { name: '第一张 图片预览' })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens a keyboard-navigable preview, closes it before the frame, and restores focus', async () => {
    const onRequestClose = vi.fn();
    renderMedia(onRequestClose);
    const trigger = screen.getByRole('button', { name: '预览 第一张 大图' });
    fireEvent.click(trigger);

    const preview = screen.getByRole('dialog', { name: '第一张 图片预览' });
    expect(screen.getByRole('button', { name: '关闭预览' })).toHaveFocus();
    fireEvent.keyDown(preview, { key: 'ArrowRight' });
    expect(screen.getByRole('dialog', { name: '第二张 图片预览' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: /图片预览/ })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: '预览 第二张 大图' })).toHaveFocus();
    });
    expect(onRequestClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onRequestClose).toHaveBeenCalledTimes(1);
  });

  it('does not defer the selected image when reduced motion is requested', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    const mainRequests: Array<{ deferOriginal: boolean; url: string }> = [];
    const observedRenderImage = (request: ModalMediaRenderRequest<TestImage>) => {
      if (request.presentation === 'main' && request.alt) {
        mainRequests.push({
          deferOriginal: request.deferOriginal,
          url: request.image.url,
        });
      }
      return renderImage(request);
    };

    render(
      <ModalFrame ariaLabel="云海访客" onRequestClose={vi.fn()}>
        <ModalMedia
          label="云海访客"
          groups={groups}
          renderImage={observedRenderImage}
          fallback={<span role="img" aria-label="云海访客图片不可用">云海</span>}
        />
      </ModalFrame>,
    );
    fireEvent.click(screen.getByRole('button', { name: '下一张图片' }));

    expect([...mainRequests].reverse().find((request) => (
      request.url === groups[0].images[1].url
    ))?.deferOriginal).toBe(false);
  });
});
