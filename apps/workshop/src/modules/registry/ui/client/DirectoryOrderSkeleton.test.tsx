/** @vitest-environment jsdom */

import { render, screen } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DirectoryOrderSkeleton } from './DirectoryOrderSkeleton';
import { INITIAL_VISIBLE_ITEMS } from './VirtualizedPackageMasonry';

const ITEM_COUNT = 120;

/** 与 masonry.css 的默认值对应:gap 12px、`--directory-card-min: 15rem`、根字号 16px。 */
function installGridStyle() {
  vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({
    columnGap: '12px',
    fontSize: '16px',
    getPropertyValue: (property: string) => (property === '--directory-card-min' ? '15' : ''),
  } as unknown as CSSStyleDeclaration));
}

/**
 * 容器给一个盒子,瓦片给三种高度(错落预览:**规则只该看最矮的那一张**)。数值本身
 * 不必等于 CSS,这里要证明的是"按哪一个高度算"。
 */
function installBoxes(box: { width: number; top: number }) {
  const heights = [500, 200, 320];
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function bounds(this: HTMLElement) {
    const index = Array.from(document.querySelectorAll('.c-directory-order__tile')).indexOf(this);
    return {
      x: 0, y: box.top, top: box.top, left: 0, right: box.width, bottom: box.top,
      width: box.width, height: index < 0 ? 0 : heights[index % heights.length]!,
      toJSON: () => ({}),
    } as DOMRect;
  });
}

function installViewport(viewport: { height: number }) {
  vi.spyOn(window, 'innerHeight', 'get').mockImplementation(() => viewport.height);
}

function tileCount(): number {
  return screen.getByRole('status').querySelectorAll('.c-directory-order__tile').length;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('directory order skeleton tiles', () => {
  it('falls back to the masonry static window before the container has a box', () => {
    installGridStyle();
    installBoxes({ width: 0, top: 226 });
    installViewport({ height: 2_400 });

    render(<DirectoryOrderSkeleton exiting={false} itemCount={ITEM_COUNT} />);

    expect(tileCount()).toBe(INITIAL_VISIBLE_ITEMS);
  });

  it('stops waiting on the static window once the container can be measured', () => {
    installGridStyle();
    installBoxes({ width: 1429, top: 226 });
    installViewport({ height: 2_400 });

    render(<DirectoryOrderSkeleton exiting={false} itemCount={ITEM_COUNT} />);

    expect(tileCount()).toBeGreaterThan(INITIAL_VISIBLE_ITEMS);
  });

  it('recomputes when the viewport changes', () => {
    const viewport = { height: 2_400 };
    installGridStyle();
    installBoxes({ width: 1429, top: 226 });
    installViewport(viewport);

    let notify: (() => void) | undefined;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { notify = callback; }
      observe = () => undefined;
      disconnect = () => undefined;
    });

    render(<DirectoryOrderSkeleton exiting={false} itemCount={ITEM_COUNT} />);
    const tall = tileCount();

    act(() => {
      viewport.height = 900;
      notify?.();
    });

    expect(tileCount()).toBeLessThan(tall);
  });

  it('sketches at most as many tiles as the directory holds', () => {
    installGridStyle();
    installBoxes({ width: 1429, top: 226 });
    installViewport({ height: 2_400 });

    render(<DirectoryOrderSkeleton exiting={false} itemCount={4} />);

    // 条目数就是上限:覆盖一屏需要更多,这里仍然只画目录里有的那么多。
    expect(tileCount()).toBe(4);
  });
});
