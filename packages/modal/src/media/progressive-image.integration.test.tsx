import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import { ModalFrame } from '@daoyuan/modal/frame';
import {
  ModalMedia,
  type ModalMediaGroup,
  type ModalMediaRenderRequest,
} from '@daoyuan/modal/media';

import { createImageComponents } from '@daoyuan/ui/image/components';
import { createImageAdapter } from '@daoyuan/ui/image/client';

const testImageAdapter = createImageAdapter({
  widths: [256, 640, 1_920],
  deviceWidths: [640, 1_920],
  resolveSource: (source) => source,
  buildUrl: (source, width) => `${source}?width=${width}`,
});

/** Exercises the shared Media owner through the progressive image the modal renders. */
const { ProgressiveImage } = createImageComponents(testImageAdapter.Image, testImageAdapter.getImageRequest);

type TestPortrait = {
  url: string;
  label: string;
  width: number;
  height: number;
  blurDataURL: string;
};

/** One virtual clock per test; time moves only through `clock.advance`. */
const clock = installEffectTestClock();

function portrait(name: string): TestPortrait {
  const url = `https://cdn.daoyuan.mayuworld.com/characters/images/v1/${name}.webp`;
  return {
    url,
    label: name,
    width: 900,
    height: 1_200,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
  };
}

const first = portrait('第一张');
const second = portrait('第二张');
const third = portrait('第三张');
const groups: readonly ModalMediaGroup<TestPortrait>[] = [{
  id: 'portraits',
  label: '立绘',
  images: [first, second, third],
}];

function renderPortrait(request: ModalMediaRenderRequest<TestPortrait>) {
  return (
    <ProgressiveImage
      key={`${request.presentation}:${request.image.url}`}
      source={request.image}
      preserveThumbnail={request.presentation === 'main'}
      deferOriginal={request.deferOriginal}
      alt={request.alt}
      className={request.className}
      style={request.style}
      draggable={request.draggable}
      onPresentationReady={request.onPresentationReady}
      onLoad={request.onLoad}
      onError={request.onError}
    />
  );
}

function renderPortraitMedia(
  warmImages?: (images: readonly TestPortrait[]) => void,
) {
  return render(
    <ModalFrame ariaLabel="测试立绘" onRequestClose={vi.fn()}>
      <ModalMedia
        label="测试立绘"
        groups={groups}
        renderImage={renderPortrait}
        warmImages={warmImages}
        fallback={<span role="status">立绘不可用</span>}
      />
    </ModalFrame>,
    { wrapper: clock.Provider },
  );
}

describe('Modal media with progressive images', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('exposes only the latest portrait during rapid selection', () => {
    renderPortraitMedia();

    fireEvent.click(screen.getByRole('button', { name: "Next image" }));
    fireEvent.click(screen.getByRole('button', { name: "Next image" }));

    expect(screen.getByRole('img', { name: '第三张' })).toBeInTheDocument();
    expect(screen.queryByRole('img', { name: '第一张' })).not.toBeInTheDocument();
    expect(screen.queryByRole('img', { name: '第二张' })).not.toBeInTheDocument();
  });

  it('keeps the latest decoded thumbnail when switching again during its reveal', async () => {
    renderPortraitMedia();
    const next = screen.getByRole('button', { name: 'Next image' });
    fireEvent.click(next);
    const backing = screen.getByRole('img', { name: second.label });
    await act(async () => { fireEvent.load(backing); });

    fireEvent.click(next);
    expect(backing).toBeVisible();
    expect(screen.getByRole('img')).toHaveAccessibleName(third.label);
  });

  it('mounts the selected original immediately when motion is reduced', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    renderPortraitMedia();

    fireEvent.click(screen.getByRole('button', { name: "Next image" }));

    expect(screen.getByRole('img', { name: '第二张' })).toHaveAttribute(
      'src',
      second.url,
    );
  });

  it('shows the fallback when a revisited portrait fails', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    renderPortraitMedia();

    fireEvent.click(screen.getByRole('button', { name: "Next image" }));
    fireEvent.click(screen.getByRole('button', { name: "Previous image" }));
    fireEvent.error(screen.getByRole('img', { name: '第一张' }));

    expect(screen.getByText('立绘不可用')).toBeInTheDocument();
  });

  it('waits for the selected presentation to settle before warming neighbors', async () => {
    const warmImages = vi.fn<(images: readonly TestPortrait[]) => void>();
    renderPortraitMedia(warmImages);
    await clock.advance(1_000);
    warmImages.mockClear();

    fireEvent.click(screen.getByRole('button', { name: "Next image" }));
    await clock.advance(1_000);
    expect(warmImages).not.toHaveBeenCalled();

    await act(async () => {
      fireEvent.load(screen.getByRole('img', { name: '第二张' }));
      await Promise.resolve();
    });
    await clock.advance(1_000);
    await clock.advance(1_000);

    expect(warmImages).toHaveBeenCalled();
  });

  it('starts the original alongside the initial backing without a selection transition', () => {
    renderPortraitMedia();

    expect(screen.getByRole('img', { name: '第一张' })).toHaveAttribute(
      'src',
      first.url,
    );
  });
});
