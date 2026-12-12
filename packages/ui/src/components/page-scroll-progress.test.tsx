// @vitest-environment jsdom

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PageScrollProgress } from './page-scroll-progress';

/**
 * Animation frames the test paints by hand: the indicator measures
 * to frames, and jsdom paints none a test could wait for deterministically.
 */
let frames = new Map<number, FrameRequestCallback>();
let nextFrame = 1;

beforeEach(() => {
  frames = new Map();
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const id = nextFrame++;
    frames.set(id, callback);
    return id;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => { frames.delete(id); });
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Lets React commit what is queued and paints frames until none waits. */
async function settle(): Promise<void> {
  await act(async () => {
    for (let painted = 0; painted < 20 && frames.size > 0; painted += 1) {
      const due = frames;
      frames = new Map();
      for (const callback of due.values()) callback(painted * 16);
      await Promise.resolve();
    }
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  document.documentElement.scrollTop = 0;
});

describe('PageScrollProgress', () => {
  it('tracks page position, ignores sidebar scrolling, and updates after layout changes', async () => {
    let height = 1000;
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockImplementation(() => height);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(200);
    render(<><PageScrollProgress label="目录浏览进度" /><aside aria-label="分类" /></>);
    const progress = screen.getByRole('progressbar', { name: '目录浏览进度' });
    expect(progress).toHaveAttribute('aria-valuenow', '0');

    act(() => {
      document.documentElement.scrollTop = 400;
      fireEvent.scroll(window);
    });
    await settle();
    expect(progress).toHaveAttribute('aria-valuenow', '50');
    document.documentElement.scrollTop = 600;
    fireEvent.scroll(screen.getByRole('complementary', { name: '分类' }));
    await settle();
    expect(progress).toHaveAttribute('aria-valuenow', '50');
    document.documentElement.scrollTop = 400;

    act(() => {
      height = 600;
      fireEvent.resize(window);
    });
    await settle();
    expect(progress).toHaveAttribute('aria-valuenow', '100');
  });

  it('does not present a scroll indicator when all content fits', () => {
    vi.spyOn(document.documentElement, 'scrollHeight', 'get').mockReturnValue(500);
    vi.spyOn(document.documentElement, 'clientHeight', 'get').mockReturnValue(500);
    render(<PageScrollProgress />);
    expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
  });
});
