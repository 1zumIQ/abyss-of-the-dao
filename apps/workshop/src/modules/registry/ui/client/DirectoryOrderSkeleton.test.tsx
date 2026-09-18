/** @vitest-environment jsdom */

import { render } from '@testing-library/react';
import { act } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DirectoryOrderSkeleton } from './DirectoryOrderSkeleton';
import { INITIAL_VISIBLE_ITEMS } from './VirtualizedPackageMasonry';

const ITEM_COUNT = 120;

type Box = { width: number; top: number };

/** 与 masonry.css 默认值一致:gap 12px、`--directory-card-min: 15rem`、根字号 16px。 */
function installGridStyle() {
  vi.spyOn(window, 'getComputedStyle').mockImplementation(() => ({
    columnGap: '12px',
    fontSize: '16px',
    getPropertyValue: (property: string) => (property === '--directory-card-min' ? '15' : ''),
  } as unknown as CSSStyleDeclaration));
}

function installBox(box: Box) {
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function bounds(this: HTMLElement) {
    return {
      x: 0, y: box.top, top: box.top, left: 0, right: box.width, bottom: box.top, width: box.width, height: 0,
      toJSON: () => ({}),
    } as DOMRect;
  });
}

function installViewportHeight(height: number) {
  vi.spyOn(window, 'innerHeight', 'get').mockReturnValue(height);
}

function tileCount(): number {
  return document.querySelectorAll('.c-directory-order__tile').length;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('directory order skeleton tiles', () => {
  it('falls back to the static window before the container has a box', () => {
    installGridStyle();
    installBox({ width: 0, top: 226 });
    installViewportHeight(2_400);

    render(<DirectoryOrderSkeleton exiting={false} itemCount={ITEM_COUNT} />);

    expect(tileCount()).toBe(INITIAL_VISIBLE_ITEMS);
  });

  it('covers the first screen once the container can be measured', () => {
    installGridStyle();
    // 1429px 宽 → 5 列 × 276.2px;视口 2400px 高、骨架顶端 226px。
    installBox({ width: 1429, top: 226 });
    installViewportHeight(2_400);

    render(<DirectoryOrderSkeleton exiting={false} itemCount={ITEM_COUNT} />);

    // 行高 = 276.2 × 2:3 + 128 = 542.3;2174px 要 5 行(含余量)… 共 6 行 × 5 列。
    expect(tileCount()).toBe(30);
  });

  it('recomputes when the container box changes', () => {
    installGridStyle();
    const box: Box = { width: 1429, top: 226 };
    installBox(box);
    installViewportHeight(2_400);

    let notify: (() => void) | undefined;
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { notify = callback; }
      observe = () => undefined;
      disconnect = () => undefined;
    });

    render(<DirectoryOrderSkeleton exiting={false} itemCount={ITEM_COUNT} />);
    expect(tileCount()).toBe(30);

    // 窗口被拉窄:2 列 × 294px → 行高 569px,仍是 5 行。
    act(() => {
      box.width = 600;
      notify?.();
    });

    expect(tileCount()).toBe(10);
  });

  it('sketches at most as many tiles as the directory holds', () => {
    installGridStyle();
    installBox({ width: 1429, top: 226 });
    installViewportHeight(2_400);

    render(<DirectoryOrderSkeleton exiting={false} itemCount={4} />);

    expect(tileCount()).toBe(4);
  });
});
