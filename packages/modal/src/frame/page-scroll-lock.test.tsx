import { afterEach, describe, expect, it, vi } from 'vitest';

import { lockModalPageScroll, primeModalPageScrollLock } from './page-scroll-lock';

/** A page scrolled to 240 in an 800px viewport, and how often its geometry was read. */
function scrolledPage() {
  const page = { scrollY: 240, reads: 0 };
  vi.spyOn(window, 'scrollY', 'get').mockImplementation(() => { page.reads += 1; return page.scrollY; });
  vi.spyOn(window, 'innerHeight', 'get').mockImplementation(() => { page.reads += 1; return 800; });
  vi.spyOn(window, 'scrollTo').mockImplementation(((options: ScrollToOptions) => {
    page.scrollY = options.top!;
  }) as typeof window.scrollTo);
  return page;
}

const nextFrame = () => new Promise<number>((resolve) => { requestAnimationFrame(resolve); });

describe('lockModalPageScroll', () => {
  let release: () => void;
  afterEach(async () => {
    release();
    await vi.waitFor(() => expect(document.body.style.minHeight).toBe(''));
    vi.restoreAllMocks();
  });

  it('locks a primed page without reading its geometry in the commit', () => {
    const page = scrolledPage();
    primeModalPageScrollLock();
    page.reads = 0;

    release = lockModalPageScroll();

    expect(page.reads).toBe(0);
    expect(document.body.style.minHeight).toBe('1040px');
  });

  it('restores a scroll the route commit clamped before the next paint', async () => {
    const page = scrolledPage();
    primeModalPageScrollLock();
    page.scrollY = 0;

    release = lockModalPageScroll();
    await nextFrame();

    expect(page.scrollY).toBe(240);
  });
});
