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

vi.mock('overlayscrollbars', () => ({
  OverlayScrollbars: scrollbarMock.overlayScrollbars,
}));

describe('WikiScrollbarCompatibility', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    scrollbarMock.instances.length = 0;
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

  it('leaves Chrome-style native overlay scrollbars untouched', () => {
    scrollbarMock.overlayScrollbars.env.mockReturnValue({
      scrollbarsOverlaid: { x: true, y: true },
    });

    render(<WikiScrollbarCompatibility />);

    expect(scrollbarMock.overlayScrollbars).not.toHaveBeenCalled();
  });

  it('defers initialization and only enhances active vertical scroll regions', async () => {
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
    await act(async () => {
      vi.runAllTimers();
    });

    expect(scrollbarMock.overlayScrollbars).toHaveBeenCalledWith(
      expect.objectContaining({
        target: document.body,
        cancel: expect.objectContaining({ nativeScrollbarsOverlaid: true, body: false }),
      }),
      expect.objectContaining({
        scrollbars: expect.objectContaining({ theme: 'os-theme-daoyuan' }),
      }),
    );
    expect(scrollbarMock.overlayScrollbars).toHaveBeenCalledWith(
      expect.objectContaining({
        target: screen.getByTestId('active-scroll-region'),
      }),
      expect.any(Object),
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
});
