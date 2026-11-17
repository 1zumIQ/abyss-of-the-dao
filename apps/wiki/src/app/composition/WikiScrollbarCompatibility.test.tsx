import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WikiScrollbarCompatibility } from './WikiScrollbarCompatibility';

const scrollbarMock = vi.hoisted(() => {
  const instances: Array<{ destroy: ReturnType<typeof vi.fn> }> = [];
  const overlayScrollbars = vi.fn((_target: unknown, options?: unknown) => {
    if (options === undefined) {
      return undefined;
    }

    const instance = {
      destroy: vi.fn(),
      state: () => ({ destroyed: false }),
    };
    instances.push(instance);
    return instance;
  });

  return {
    instances,
    overlayScrollbars: Object.assign(overlayScrollbars, {
      env: vi.fn(),
    }),
  };
});

const appEntranceMock = vi.hoisted(() => ({ readiness: [] as Array<{ ready: boolean }> }));

vi.mock('@daoyuan/ui/app-entrance', () => ({
  useAppEntranceReadiness: (readiness: { ready: boolean }) => {
    appEntranceMock.readiness.push(readiness);
  },
}));

vi.mock('overlayscrollbars', () => ({
  OverlayScrollbars: scrollbarMock.overlayScrollbars,
}));

describe('WikiScrollbarCompatibility', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    scrollbarMock.instances.length = 0;
    appEntranceMock.readiness.length = 0;
    scrollbarMock.overlayScrollbars.mockClear();
    scrollbarMock.overlayScrollbars.env.mockReset();
    vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => (
      window.setTimeout(() => callback(0), 0)
    ));
    vi.stubGlobal('cancelAnimationFrame', (handle: number) => {
      window.clearTimeout(handle);
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('leaves Chrome-style native overlay scrollbars untouched and releases the entrance at once', async () => {
    scrollbarMock.overlayScrollbars.env.mockReturnValue({
      scrollbarsOverlaid: { x: true, y: true },
    });

    render(<WikiScrollbarCompatibility />);
    expect(appEntranceMock.readiness.at(-1)).toEqual({ ready: false });
    await act(async () => {
      await vi.dynamicImportSettled();
    });

    expect(scrollbarMock.overlayScrollbars).not.toHaveBeenCalled();
    expect(appEntranceMock.readiness.at(-1)).toEqual({ ready: true });
  });

  it('keeps the React root native and only enhances active vertical scroll regions', async () => {
    scrollbarMock.overlayScrollbars.env.mockReturnValue({
      scrollbarsOverlaid: { x: false, y: false },
    });

    const { unmount } = render(
      <>
        <div
          className="c-scroll-region"
          data-testid="active-scroll-region"
          style={{ overflowY: 'auto' }}
        />
        <div
          className="c-scroll-region"
          data-testid="inactive-scroll-region"
          style={{ overflowY: 'visible' }}
        />
        <WikiScrollbarCompatibility />
      </>,
    );

    window.dispatchEvent(new Event('load'));
    await vi.dynamicImportSettled();
    await act(async () => {
      vi.runAllTimers();
    });

    expect(scrollbarMock.overlayScrollbars).not.toHaveBeenCalledWith(
      expect.objectContaining({ target: document.body }),
      expect.anything(),
    );
    expect(scrollbarMock.overlayScrollbars).toHaveBeenCalledWith(
      expect.objectContaining({
        target: screen.getByTestId('active-scroll-region'),
        elements: expect.objectContaining({
          viewport: screen.getByTestId('active-scroll-region'),
        }),
      }),
      expect.objectContaining({
        scrollbars: expect.objectContaining({ theme: 'os-theme-daoyuan' }),
      }),
    );
    expect(scrollbarMock.overlayScrollbars).not.toHaveBeenCalledWith(
      expect.objectContaining({
        target: screen.getByTestId('inactive-scroll-region'),
      }),
      expect.anything(),
    );

    unmount();
    scrollbarMock.instances.forEach((instance) => {
      expect(instance.destroy).toHaveBeenCalled();
    });
  });

  it('enhances regions added later and skips mutations that touch none', async () => {
    scrollbarMock.overlayScrollbars.env.mockReturnValue({
      scrollbarsOverlaid: { x: false, y: false },
    });
    const { unmount } = render(
      <>
        <div className="c-scroll-region" style={{ overflowY: 'visible' }} />
        <WikiScrollbarCompatibility />
      </>,
    );
    window.dispatchEvent(new Event('load'));
    await vi.dynamicImportSettled();
    await act(async () => {
      vi.runAllTimers();
    });
    // Mutation records are delivered in a microtask; the frame runs after them.
    const settleMutations = () => act(async () => {
      await Promise.resolve();
      vi.runAllTimers();
    });
    const computedStyle = vi.spyOn(window, 'getComputedStyle');

    const unrelated = document.createElement('p');
    document.body.append(unrelated);
    await settleMutations();
    expect(computedStyle).not.toHaveBeenCalled();

    const region = document.createElement('div');
    region.className = 'c-scroll-region';
    region.style.overflowY = 'auto';
    const host = document.createElement('section');
    host.append(region);
    document.body.append(host);
    await settleMutations();
    expect(scrollbarMock.overlayScrollbars).toHaveBeenCalledWith(
      expect.objectContaining({ target: region }),
      expect.anything(),
    );

    const [instance] = scrollbarMock.instances;
    host.remove();
    await settleMutations();
    expect(instance?.destroy).toHaveBeenCalled();

    unrelated.remove();
    unmount();
  });

  it('keeps enhanced regions across a resize and only drops those that stop scrolling', async () => {
    scrollbarMock.overlayScrollbars.env.mockReturnValue({
      scrollbarsOverlaid: { x: false, y: false },
    });
    const { unmount } = render(
      <>
        <div className="c-scroll-region" data-testid="steady" style={{ overflowY: 'auto' }} />
        <div className="c-scroll-region" data-testid="breakpoint" style={{ overflowY: 'auto' }} />
        <WikiScrollbarCompatibility />
      </>,
    );
    await vi.dynamicImportSettled();
    await act(async () => {
      vi.runAllTimers();
    });
    expect(scrollbarMock.instances).toHaveLength(2);
    const [steady, breakpoint] = scrollbarMock.instances;

    // A drag fires many resize events; the regions that still scroll keep their scrollbars throughout.
    for (let index = 0; index < 5; index += 1) window.dispatchEvent(new Event('resize'));
    await act(async () => {
      vi.runAllTimers();
    });
    expect(steady?.destroy).not.toHaveBeenCalled();
    expect(breakpoint?.destroy).not.toHaveBeenCalled();
    expect(scrollbarMock.instances).toHaveLength(2);

    // The enhancement's own markers do not count as the page's overflow.
    const region = screen.getByTestId('breakpoint');
    region.setAttribute('data-overlayscrollbars-viewport', 'overflowYScroll');
    region.style.overflowY = 'visible';
    window.dispatchEvent(new Event('resize'));
    await act(async () => {
      vi.runAllTimers();
    });
    expect(breakpoint?.destroy).toHaveBeenCalledOnce();
    expect(steady?.destroy).not.toHaveBeenCalled();
    expect(region.getAttribute('data-overlayscrollbars-viewport')).toBe('overflowYScroll');

    unmount();
  });

  it('holds the document entrance until the first pass has enhanced the regions', async () => {
    scrollbarMock.overlayScrollbars.env.mockReturnValue({
      scrollbarsOverlaid: { x: false, y: false },
    });
    const { unmount } = render(
      <>
        <div className="c-scroll-region" style={{ overflowY: 'auto' }} />
        <WikiScrollbarCompatibility />
      </>,
    );
    expect(appEntranceMock.readiness.at(-1)).toEqual({ ready: false });

    await vi.dynamicImportSettled();
    await act(async () => {
      vi.runAllTimers();
    });
    expect(scrollbarMock.instances).toHaveLength(1);
    expect(appEntranceMock.readiness.at(-1)).toEqual({ ready: true });
    unmount();
  });
});
