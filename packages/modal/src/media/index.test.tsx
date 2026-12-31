import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';

import { ModalFrame } from '@daoyuan/modal/frame';
import { modalMessages } from '@daoyuan/modal/messages';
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

/** One virtual clock per test; time moves only through `clock.advance`. */
const clock = installEffectTestClock();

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
    { wrapper: clock.Provider },
  );
}

describe('ModalMedia', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('switches images with controls, arrow keys, and horizontal touch gestures', () => {
    renderMedia();
    expect(screen.getByRole('img', { name: '第一张' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
    expect(screen.getByRole('img', { name: '第二张' })).toBeInTheDocument();

    fireEvent.keyDown(screen.getByRole('button', { name: 'Preview 第二张 at full size' }), {
      key: 'ArrowLeft',
    });
    expect(screen.getByRole('img', { name: '第一张' })).toBeInTheDocument();

    const trigger = screen.getByRole('button', { name: 'Preview 第一张 at full size' });
    fireEvent.touchStart(trigger, { touches: [{ clientX: 120, clientY: 20 }] });
    fireEvent.touchEnd(trigger, { changedTouches: [{ clientX: 20, clientY: 24 }] });
    expect(screen.getByRole('img', { name: '第二张' })).toBeInTheDocument();
  });

  it('keeps the displayed image when returning before its replacement loads', () => {
    renderMedia();
    const displayed = screen.getByRole('img', { name: groups[0].images[0].label });
    fireEvent.load(displayed);

    fireEvent.click(screen.getByRole('button', { name: modalMessages.en.nextImage }));
    const pending = screen.getByRole('img', { name: groups[0].images[1].label });
    expect(displayed).toBeVisible();
    expect(displayed).toHaveAttribute('src', groups[0].images[0].url);

    fireEvent.click(screen.getByRole('button', { name: modalMessages.en.previousImage }));
    expect(screen.getByRole('img')).toBe(displayed);
    expect(pending).not.toBeInTheDocument();
  });

  it('falls back only the failed active image', () => {
    renderMedia();
    fireEvent.error(screen.getByRole('img', { name: '第一张' }));
    expect(screen.getByRole('img', { name: '云海访客图片不可用' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
    expect(screen.getByRole('img', { name: '第二张' })).toBeInTheDocument();
  });

  it.each(['mouse', 'touch'])('keeps %s preview gestures inside the preview and ignores cancelled navigation', (pointerType) => {
    renderMedia();
    fireEvent.click(screen.getByRole('button', { name: 'Preview 第一张 at full size' }));
    const preview = screen.getByRole('dialog', { name: '第一张 image preview' });
    const image = within(preview).getByRole('img', { name: '第一张' });
    const pointer = { pointerId: 1, pointerType, isPrimary: true, button: 0, clientX: 100, clientY: 100 };

    fireEvent.pointerDown(image, pointer);
    fireEvent.pointerUp(image, pointer);
    // Browsers may synthesize compatibility mouse events after touch input.
    fireEvent.mouseDown(image, pointer);
    fireEvent.mouseUp(image, pointer);

    fireEvent.pointerDown(image, pointer);
    fireEvent.pointerCancel(image, pointer);
    fireEvent.pointerUp(image, { ...pointer, clientX: 20 });
    expect(screen.getByRole('dialog', { name: '第一张 image preview' })).toBeInTheDocument();

    fireEvent.pointerDown(image, pointer);
    fireEvent.pointerUp(image, pointer);

    fireEvent.pointerDown(image, pointer);
    fireEvent.pointerUp(image, { ...pointer, clientX: 20 });
    expect(screen.getByRole('dialog', {
      name: `${pointerType === 'touch' ? '第二张' : '第一张'} image preview`,
    })).toBeInTheDocument();
  });

  it('keeps the preview open until a close action is requested', async () => {
    renderMedia();
    fireEvent.click(screen.getByRole('button', { name: 'Preview 第一张 at full size' }));

    await clock.advance(1_000);
    expect(screen.getByRole('dialog', { name: '第一张 image preview' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Close preview' }));
    await clock.advance(1_000);
    expect(screen.queryByRole('dialog', { name: '第一张 image preview' })).not.toBeInTheDocument();
  });

  it('opens a keyboard-navigable preview, closes it before the frame, and restores focus', async () => {
    const onRequestClose = vi.fn();
    renderMedia(onRequestClose);
    const trigger = screen.getByRole('button', { name: 'Preview 第一张 at full size' });
    fireEvent.click(trigger);

    const preview = screen.getByRole('dialog', { name: '第一张 image preview' });
    expect(screen.getByRole('button', { name: 'Close preview' })).toHaveFocus();
    fireEvent.keyDown(preview, { key: 'ArrowRight' });
    expect(screen.getByRole('dialog', { name: '第二张 image preview' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog', { name: '第二张 image preview' })).toBeInTheDocument();
    // The preview plays its exit before it unmounts.
    await clock.advance(1_000);
    expect(screen.queryByRole('dialog', { name: '第二张 image preview' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Preview 第二张 at full size' })).toHaveFocus();
    expect(onRequestClose).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(onRequestClose).toHaveBeenCalledTimes(1);
  });

  it('starts the full image when a selected backing remains pending', async () => {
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
      { wrapper: clock.Provider },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Next image' }));

    expect(screen.queryByRole('img', { name: '完整 第二张' })).not.toBeInTheDocument();
    await clock.advance(1_000);
    expect(screen.getByRole('img', { name: '完整 第二张' })).toBeInTheDocument();
    expect(warmImages).not.toHaveBeenCalled();

    fireEvent.load(screen.getByRole('img', { name: '完整 第二张' }));
    await clock.advance(1_000);
    await clock.advance(1_000);

    expect(warmImages).toHaveBeenCalled();
  });

  it('falls back when the full image fails after a pending backing', async () => {

    render(
      <ModalFrame ariaLabel="云海访客" onRequestClose={vi.fn()}>
        <ModalMedia
          label="云海访客"
          groups={groups}
          renderImage={renderImageWithPendingBacking}
          fallback={<span role="img" aria-label="云海访客图片不可用">云海</span>}
        />
      </ModalFrame>,
      { wrapper: clock.Provider },
    );
    fireEvent.click(screen.getByRole('button', { name: 'Next image' }));
    await clock.advance(1_000);
    fireEvent.error(screen.getByRole('img', { name: '完整 第二张' }));

    expect(screen.getByRole('img', { name: '云海访客图片不可用' })).toBeInTheDocument();
  });
});
