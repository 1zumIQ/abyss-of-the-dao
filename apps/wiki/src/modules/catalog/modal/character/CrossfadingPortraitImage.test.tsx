import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PortraitAsset } from '@daoyuan/catalog/character/domain';

import { CrossfadingPortraitImage } from './CrossfadingPortraitImage';

function portrait(
  name: string,
  origin = 'https://assets.example',
): PortraitAsset {
  const url = `${origin}/characters/images/v1/${name}.webp`;
  return {
    url,
    width: 900,
    height: 1_200,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
    og: {
      url: `${url}.jpg`,
      width: 450,
      height: 600,
    },
  };
}

const first = portrait('first');
const second = portrait('second');
const third = portrait('third');

function renderPortrait(source: PortraitAsset) {
  return (
    <CrossfadingPortraitImage
      source={source}
      alt="测试立绘"
      className="portrait"
    />
  );
}

describe('CrossfadingPortraitImage', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('exposes only the latest portrait during a rapid switch', () => {
    const { rerender } = render(renderPortrait(first));

    rerender(renderPortrait(second));
    rerender(renderPortrait(third));

    const exposedPortraits = screen.getAllByRole('img', { name: '测试立绘' });
    expect(exposedPortraits).toHaveLength(1);
    expect(exposedPortraits[0]).toHaveAttribute('src', third.url);
  });

  it('mounts the selected original immediately when motion is reduced', () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    const reducedFirst = portrait('reduced-first', 'https://cdn.daoyuan.mayuworld.com');
    const reducedSecond = portrait('reduced-second', 'https://cdn.daoyuan.mayuworld.com');
    const { rerender } = render(renderPortrait(reducedFirst));

    rerender(renderPortrait(reducedSecond));

    expect(screen.getByRole('img', { name: '测试立绘' })).toHaveAttribute(
      'src',
      reducedSecond.url,
    );
  });

  it('shows the fallback when a revisited original fails', async () => {
    vi.useFakeTimers();
    const { rerender } = render(
      <CrossfadingPortraitImage
        source={first}
        alt="测试立绘"
        className="portrait"
        fallback={<span role="status">立绘不可用</span>}
      />,
    );
    const firstImage = screen.getByRole('img', { name: '测试立绘' });
    await act(async () => {
      fireEvent.load(firstImage);
      await Promise.resolve();
    });

    rerender(
      <CrossfadingPortraitImage
        source={second}
        alt="测试立绘"
        className="portrait"
        fallback={<span role="status">立绘不可用</span>}
      />,
    );
    act(() => vi.runOnlyPendingTimers());
    await act(async () => {
      fireEvent.load(screen.getByRole('img', { name: '测试立绘' }));
      await Promise.resolve();
    });
    rerender(
      <CrossfadingPortraitImage
        source={first}
        alt="测试立绘"
        className="portrait"
        fallback={<span role="status">立绘不可用</span>}
      />,
    );

    fireEvent.error(screen.getByRole('img', { name: '测试立绘' }));

    expect(screen.getByRole('status')).toBeInTheDocument();
  });

  it('waits for the selected portrait to settle before warming another original', async () => {
    vi.useFakeTimers();
    let warmedSource = '';
    class WarmImage {
      decode = async () => {};
      fetchPriority = '';
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;
      private resource = '';

      get src() {
        return this.resource;
      }

      set src(resource: string) {
        this.resource = resource;
        warmedSource = resource;
        if (resource) queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', WarmImage);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback) => {
      callback({ didTimeout: false, timeRemaining: () => 50 });
      return 1;
    });
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    const { rerender, unmount } = render(renderPortrait(first));

    rerender(
      <CrossfadingPortraitImage
        source={second}
        warmSources={[third]}
        alt="测试立绘"
        className="portrait"
      />,
    );

    expect(warmedSource).toBe('');

    act(() => vi.runOnlyPendingTimers());
    await act(async () => Promise.resolve());
    expect(warmedSource).toBe(third.url);
    unmount();
  });

  it('keeps the three most recently presented originals ahead of background warmup', async () => {
    vi.useFakeTimers();
    const cachedFirst = portrait('cached-first', 'https://cdn.daoyuan.mayuworld.com');
    const cachedSecond = portrait('cached-second', 'https://cdn.daoyuan.mayuworld.com');
    const cachedThird = portrait('cached-third', 'https://cdn.daoyuan.mayuworld.com');
    const warmedFourth = portrait('warmed-fourth', 'https://cdn.daoyuan.mayuworld.com');
    const renderCachedPortrait = (
      source: PortraitAsset,
      warmSources: readonly PortraitAsset[] = [],
    ) => (
      <CrossfadingPortraitImage
        source={source}
        warmSources={warmSources}
        alt="缓存测试立绘"
        className="portrait"
        fallback={<span role="status">缓存立绘不可用</span>}
      />
    );
    const { rerender } = render(renderCachedPortrait(cachedFirst));
    const settleOriginal = async () => {
      act(() => vi.runOnlyPendingTimers());
      const image = screen.getByRole('img', { name: '缓存测试立绘' });
      await act(async () => {
        fireEvent.load(image);
        await Promise.resolve();
      });
    };

    await settleOriginal();
    rerender(renderCachedPortrait(cachedSecond));
    await settleOriginal();
    rerender(renderCachedPortrait(cachedThird));
    await settleOriginal();

    let warmedSource = '';
    class WarmImage {
      decode = async () => {};
      fetchPriority = '';
      onerror: (() => void) | null = null;
      onload: (() => void) | null = null;
      private resource = '';

      get src() {
        return this.resource;
      }

      set src(resource: string) {
        this.resource = resource;
        warmedSource = resource;
        if (resource) queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', WarmImage);
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
      callback(0);
      return 1;
    });
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('requestIdleCallback', (callback: IdleRequestCallback) => {
      callback({ didTimeout: false, timeRemaining: () => 50 });
      return 1;
    });
    vi.stubGlobal('cancelIdleCallback', vi.fn());
    rerender(renderCachedPortrait(cachedThird, [warmedFourth]));
    await act(async () => Promise.resolve());
    expect(warmedSource).toBe(warmedFourth.url);

    rerender(renderCachedPortrait(cachedFirst));
    expect(screen.getByRole('img', { name: '缓存测试立绘' })).toHaveAttribute(
      'src',
      cachedFirst.url,
    );
  });
});
