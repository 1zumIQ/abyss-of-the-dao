import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  PortraitAsset,
  PortraitVariant,
} from '@daoyuan/catalog/character/domain';

import { ModalPortraitControls } from './ModalPortraitControls';

const blurDataURL = 'data:image/webp;base64,UklGRg==';

function portrait(index: number): PortraitAsset {
  const url = `https://assets.example/characters/images/v1/portrait-${index}.image.webp`;
  return {
    url,
    width: 900,
    height: 1_200,
    blurDataURL,
    og: {
      url: `${url}.jpg`,
      width: 450,
      height: 600,
    },
  };
}

function portraitGroups(count: number): Readonly<Record<PortraitVariant, readonly PortraitAsset[]>> {
  return {
    male: Array.from({ length: count }, (_, index) => portrait(index)),
    female: [],
    special: [portrait(100), portrait(101)],
  };
}

describe('ModalPortraitControls', () => {
  describe('mobile tap preview', () => {
    const TAP_PREVIEW_DURATION_MS = 1_100;

    const renderControls = (activeVariant: PortraitVariant = 'male') => render(
      <ModalPortraitControls
        portraitGroups={portraitGroups(4)}
        activeIndex={0}
        activeVariant={activeVariant}
        alternateVariant="special"
        isMobileViewport
        onIndexChange={vi.fn()}
        onVariantChange={vi.fn()}
      />,
    );

    beforeEach(() => {
      vi.useFakeTimers();
    });

    afterEach(() => {
      vi.useRealTimers();
      vi.restoreAllMocks();
    });

    const fireTouch = (
      element: Element,
      type: 'touchstart' | 'touchmove' | 'touchend',
      clientX = 0,
    ) => {
      const event = new Event(type, { bubbles: true, cancelable: true });
      Object.assign(event, {
        touches: type === 'touchend' ? [] : [{ clientX, clientY: 0 }],
      });
      fireEvent(element, event);
    };

    const flushTapPreviewFrame = () => {
      act(() => {
        vi.advanceTimersByTime(34);
      });
    };

    const findPreviewImage = (source: string) => {
      const preview = findPreview();
      if (!preview) return null;
      return screen.queryAllByTestId('modal-portrait-preview-image').find((image) => (
        image.getAttribute('src')?.includes(source)
      )) ?? null;
    };

    const findPreview = () => screen.queryByTestId('modal-portrait-preview');

    const finishPreviewExit = () => {
      const preview = findPreview();
      expect(preview).not.toBeNull();
      act(() => vi.runOnlyPendingTimers());
    };

    it('shows the tapped portrait briefly and auto-dismisses', () => {
      renderControls();
      fireEvent.click(screen.getByRole('button', { name: '第 3 张立绘' }));
      flushTapPreviewFrame();

      expect(findPreviewImage('portrait-2.image')).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(TAP_PREVIEW_DURATION_MS);
      });

      finishPreviewExit();
      expect(findPreview()).not.toBeInTheDocument();
    });

    it('waits for the selected portrait animation before showing tap feedback', () => {
      const groups = portraitGroups(4);
      const renderControlled = (activeIndex: number, sourceUrl: string, sequence: number) => (
        <ModalPortraitControls
          portraitGroups={groups}
          activeIndex={activeIndex}
          activeVariant="male"
          alternateVariant="special"
          isMobileViewport
          completedPresentation={{ sequence, sourceUrl }}
          onIndexChange={vi.fn()}
          onVariantChange={vi.fn()}
        />
      );
      const { rerender } = render(renderControlled(0, groups.male[0]!.url, 1));
      fireEvent.click(screen.getByRole('button', { name: '第 3 张立绘' }));
      expect(findPreview()).not.toBeInTheDocument();
      act(() => vi.advanceTimersToNextTimer());
      expect(findPreview()).not.toBeInTheDocument();

      rerender(renderControlled(2, groups.male[2]!.url, 2));
      act(() => vi.advanceTimersByTime(100));

      expect(findPreviewImage('portrait-2.image')).toBeInTheDocument();
    });

    it('removes stale tap feedback while a rapid follow-up portrait is presenting', () => {
      const groups = portraitGroups(4);
      const renderControlled = (activeIndex: number, sourceUrl: string, sequence: number) => (
        <ModalPortraitControls
          portraitGroups={groups}
          activeIndex={activeIndex}
          activeVariant="male"
          alternateVariant="special"
          isMobileViewport
          completedPresentation={{ sequence, sourceUrl }}
          onIndexChange={vi.fn()}
          onVariantChange={vi.fn()}
        />
      );
      const { rerender } = render(renderControlled(0, groups.male[0]!.url, 1));
      fireEvent.click(screen.getByRole('button', { name: '第 3 张立绘' }));
      rerender(renderControlled(2, groups.male[2]!.url, 2));
      act(() => vi.advanceTimersByTime(100));
      expect(findPreviewImage('portrait-2.image')).toBeInTheDocument();

      fireEvent.click(screen.getByRole('button', { name: '第 1 张立绘' }));
      expect(findPreview()).not.toBeInTheDocument();

      rerender(renderControlled(0, groups.male[0]!.url, 3));
      act(() => vi.advanceTimersByTime(100));
      expect(findPreviewImage('portrait-0.image')).toBeInTheDocument();
    });

    it('keeps the last drag preview mounted while it exits after release', () => {
      let now = 0;
      vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
        width: 88,
        height: 44,
      } as DOMRect);
      vi.spyOn(performance, 'now').mockImplementation(() => now);
      const onVariantChange = vi.fn();
      render(
        <ModalPortraitControls
          portraitGroups={portraitGroups(4)}
          activeIndex={0}
          activeVariant="male"
          alternateVariant="special"
          isMobileViewport
          onIndexChange={vi.fn()}
          onVariantChange={onVariantChange}
        />,
      );

      const variantSwitch = screen.getByRole('switch', { name: '使用特殊立绘' });
      fireTouch(variantSwitch, 'touchstart');
      fireTouch(variantSwitch, 'touchmove', 30);

      now = 200;
      fireTouch(variantSwitch, 'touchend');
      expect(onVariantChange).toHaveBeenCalledWith('special');

      finishPreviewExit();
      expect(findPreview()).not.toBeInTheDocument();
    });

    it('does not preview a tap on the already active portrait', () => {
      renderControls();
      fireEvent.click(screen.getByRole('button', { name: '第 1 张立绘' }));

      expect(findPreview()).not.toBeInTheDocument();
    });

    it('shows the tapped variant stack until the timer expires even after commit', () => {
      const { rerender } = renderControls();
      fireEvent.click(screen.getByRole('switch', { name: '使用特殊立绘' }));
      flushTapPreviewFrame();

      expect(findPreviewImage('portrait-100.image')).toBeInTheDocument();

      rerender(
        <ModalPortraitControls
          portraitGroups={portraitGroups(4)}
          activeIndex={0}
          activeVariant="special"
          alternateVariant="special"
          isMobileViewport
          onIndexChange={vi.fn()}
          onVariantChange={vi.fn()}
        />,
      );
      expect(findPreview()).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(TAP_PREVIEW_DURATION_MS);
      });

      finishPreviewExit();
      expect(findPreview()).not.toBeInTheDocument();
    });

    it('keeps desktop clicks preview-free', () => {
      render(
        <ModalPortraitControls
          portraitGroups={portraitGroups(4)}
          activeIndex={0}
          activeVariant="male"
          alternateVariant="special"
          onIndexChange={vi.fn()}
          onVariantChange={vi.fn()}
        />,
      );
      fireEvent.click(screen.getByRole('button', { name: '第 3 张立绘' }));

      expect(findPreview()).not.toBeInTheDocument();
    });

    it('lets a new hover take over an exit before dismissing gracefully', () => {
      renderControls();
      fireEvent.click(screen.getByRole('button', { name: '第 3 张立绘' }));

      const group = screen.getByRole('group', { name: '切换立绘' });
      fireEvent.pointerEnter(screen.getByRole('button', { name: '第 4 张立绘' }), {
        pointerType: 'mouse',
      });

      act(() => {
        vi.advanceTimersByTime(TAP_PREVIEW_DURATION_MS);
      });
      expect(findPreviewImage('portrait-3.image')).toBeInTheDocument();

      fireEvent.pointerLeave(group, { pointerType: 'mouse' });

      fireEvent.pointerEnter(screen.getByRole('button', { name: '第 2 张立绘' }), {
        pointerType: 'mouse',
      });
      expect(findPreviewImage('portrait-1.image')).toBeInTheDocument();

      // A late event from the canceled exit cannot unmount the new preview.
      finishPreviewExit();

      fireEvent.pointerLeave(group, { pointerType: 'mouse' });
      finishPreviewExit();
      expect(findPreview()).not.toBeInTheDocument();
    });

    it('drops an index preview whose variant is no longer active', () => {
      const { rerender } = renderControls();
      fireEvent.pointerEnter(screen.getByRole('button', { name: '第 3 张立绘' }), {
        pointerType: 'mouse',
      });
      expect(findPreview()).toBeInTheDocument();

      rerender(
        <ModalPortraitControls
          portraitGroups={portraitGroups(4)}
          activeIndex={0}
          activeVariant="female"
          alternateVariant="special"
          isMobileViewport
          onIndexChange={vi.fn()}
          onVariantChange={vi.fn()}
        />,
      );
      expect(findPreview()).not.toBeInTheDocument();
    });
  });
});
