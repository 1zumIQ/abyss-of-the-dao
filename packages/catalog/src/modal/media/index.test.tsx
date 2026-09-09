import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
      onPointerDown={request.onPointerDown}
      onPointerMove={request.onPointerMove}
      onPointerUp={request.onPointerUp}
      onPointerCancel={request.onPointerCancel}
      onLostPointerCapture={request.onLostPointerCapture}
    />
  );
}

function renderImageWithPendingBacking(request: ModalMediaRenderRequest<TestImage>) {
  return (
    <>
      <span role="img" aria-label={request.alt || undefined} />
      {request.alt && !request.deferOriginal ? (
        <img
          src={request.image.url}
          alt={`完整 ${request.alt}`}
          onLoad={() => {
            request.onPresentationReady();
            request.onLoad();
          }}
          onError={request.onError}
        />
      ) : null}
    </>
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
    vi.useRealTimers();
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

  it.each(['mouse', 'touch'])('handles %s preview gestures once and cancels interrupted gestures', (pointerType) => {
    renderMedia();
    fireEvent.click(screen.getByRole('button', { name: '预览 第一张 大图' }));
    const preview = screen.getByRole('dialog', { name: '第一张 图片预览' });
    const image = within(preview).getByRole('img', { name: '第一张' });
    const pointer = { pointerId: 1, pointerType, isPrimary: true, button: 0, clientX: 100, clientY: 100 };

    fireEvent.pointerDown(image, pointer);
    fireEvent.pointerUp(image, pointer);
    // Browsers may synthesize compatibility mouse events after touch input.
    fireEvent.mouseDown(image, pointer);
    fireEvent.mouseUp(image, pointer);
    expect(within(preview).getByText(/拖拽移动图片/)).toBeInTheDocument();

    fireEvent.pointerDown(image, pointer);
    fireEvent.pointerCancel(image, pointer);
    fireEvent.pointerUp(image, pointer);
    expect(within(preview).getByText(/拖拽移动图片/)).toBeInTheDocument();

    fireEvent.pointerDown(image, pointer);
    fireEvent.pointerUp(image, pointer);
    expect(within(preview).getByText(/轻触图片放大/)).toBeInTheDocument();

    fireEvent.pointerDown(image, pointer);
    fireEvent.pointerUp(image, { ...pointer, clientX: 20 });
    expect(screen.getByRole('dialog', {
      name: `${pointerType === 'touch' ? '第二张' : '第一张'} 图片预览`,
    })).toBeInTheDocument();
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

  it('starts the full image when a selected backing remains pending', () => {
    vi.useFakeTimers();
    const warmImages = vi.fn();

    render(
      <ModalFrame ariaLabel="云海访客" onRequestClose={vi.fn()}>
        <ModalMedia
          label="云海访客"
          groups={groups}
          renderImage={renderImageWithPendingBacking}
          warmImages={warmImages}
          fallback={<span role="img" aria-label="云海访客图片不可用">云海</span>}
        />
      </ModalFrame>,
    );
    fireEvent.click(screen.getByRole('button', { name: '下一张图片' }));

    expect(screen.queryByRole('img', { name: '完整 第二张' })).not.toBeInTheDocument();
    act(() => vi.runOnlyPendingTimers());
    expect(screen.getByRole('img', { name: '完整 第二张' })).toBeInTheDocument();
    expect(warmImages).not.toHaveBeenCalled();

    fireEvent.load(screen.getByRole('img', { name: '完整 第二张' }));
    act(() => vi.runOnlyPendingTimers());
    act(() => vi.runOnlyPendingTimers());

    expect(warmImages).toHaveBeenCalled();
  });

  it('falls back when the full image fails after a pending backing', () => {
    vi.useFakeTimers();

    render(
      <ModalFrame ariaLabel="云海访客" onRequestClose={vi.fn()}>
        <ModalMedia
          label="云海访客"
          groups={groups}
          renderImage={renderImageWithPendingBacking}
          fallback={<span role="img" aria-label="云海访客图片不可用">云海</span>}
        />
      </ModalFrame>,
    );
    fireEvent.click(screen.getByRole('button', { name: '下一张图片' }));
    act(() => vi.runOnlyPendingTimers());
    fireEvent.error(screen.getByRole('img', { name: '完整 第二张' }));

    expect(screen.getByRole('img', { name: '云海访客图片不可用' })).toBeInTheDocument();
  });
});
