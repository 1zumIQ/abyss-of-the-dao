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
  it.each([
    { mobile: true, count: 4, orientation: 'horizontal' },
    { mobile: true, count: 5, orientation: 'vertical' },
    { mobile: false, count: 5, orientation: 'horizontal' },
  ])(
    'uses $orientation indices when mobile=$mobile and count=$count',
    ({ mobile, count, orientation }) => {
      render(
        <ModalPortraitControls
          portraitGroups={portraitGroups(count)}
          activeIndex={0}
          activeVariant="male"
          alternateVariant="special"
          isMobileViewport={mobile}
          onIndexChange={vi.fn()}
          onVariantChange={vi.fn()}
        />,
      );

      const indexGroup = screen.getByRole('group', { name: '切换立绘' });
      if (orientation === 'vertical') {
        expect(indexGroup).toHaveClass('c-portrait-switch--vertical');
      } else {
        expect(indexGroup).not.toHaveClass('c-portrait-switch--vertical');
      }
    },
  );

  it('keeps the variant switch horizontal while a long mobile index group previews vertically', () => {
    render(
      <ModalPortraitControls
        portraitGroups={portraitGroups(7)}
        activeIndex={0}
        activeVariant="male"
        alternateVariant="special"
        isMobileViewport
        onIndexChange={vi.fn()}
        onVariantChange={vi.fn()}
      />,
    );

    const indexGroup = screen.getByRole('group', { name: '切换立绘' });
    const variantSwitch = screen.getByRole('switch', { name: '使用特殊立绘' });
    expect(indexGroup).toHaveClass('c-portrait-switch--vertical');
    expect(variantSwitch).not.toHaveClass('c-portrait-switch--vertical');

    fireEvent.pointerEnter(screen.getByRole('button', { name: '第 4 张立绘' }), {
      pointerType: 'mouse',
    });
    expect(document.querySelector('.c-modal-portrait-preview'))
      .toHaveClass('c-modal-portrait-preview--vertical');

    fireEvent.pointerEnter(variantSwitch, { pointerType: 'mouse' });
    expect(document.querySelector('.c-modal-portrait-preview'))
      .toHaveAttribute('data-presentation', 'stack');
  });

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

    const finishPreviewExit = () => {
      const preview = document.querySelector('.c-modal-portrait-preview')!;
      // React selects the WebKit-prefixed animation event in jsdom's style environment.
      fireEvent(preview, new Event('webkitAnimationEnd', { bubbles: true }));
    };

    it('shows the tapped portrait briefly and auto-dismisses', () => {
      renderControls();
      fireEvent.click(screen.getByRole('button', { name: '第 3 张立绘' }));

      const preview = document.querySelector('.c-modal-portrait-preview');
      const activeThumbnail = preview?.querySelector<HTMLImageElement>(
        '.c-modal-portrait-preview__item[data-active="true"] img',
      );
      expect(preview).toBeInTheDocument();
      expect(activeThumbnail?.src).toContain('portrait-2.image');

      act(() => {
        vi.advanceTimersByTime(TAP_PREVIEW_DURATION_MS);
      });
      expect(document.querySelector('.c-modal-portrait-preview'))
        .toHaveAttribute('data-state', 'exiting');

      finishPreviewExit();
      expect(document.querySelector('.c-modal-portrait-preview')).not.toBeInTheDocument();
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
      expect(document.querySelector('.c-modal-portrait-preview'))
        .toHaveAttribute('data-state', 'visible');

      now = 200;
      fireTouch(variantSwitch, 'touchend');
      expect(onVariantChange).toHaveBeenCalledWith('special');
      expect(document.querySelector('.c-modal-portrait-preview'))
        .toHaveAttribute('data-state', 'exiting');

      finishPreviewExit();
      expect(document.querySelector('.c-modal-portrait-preview')).not.toBeInTheDocument();
    });

    it('does not preview a tap on the already active portrait', () => {
      renderControls();
      fireEvent.click(screen.getByRole('button', { name: '第 1 张立绘' }));

      expect(document.querySelector('.c-modal-portrait-preview')).not.toBeInTheDocument();
    });

    it('shows the tapped variant stack until the timer expires even after commit', () => {
      const { rerender } = renderControls();
      fireEvent.click(screen.getByRole('switch', { name: '使用特殊立绘' }));

      const preview = document.querySelector('.c-modal-portrait-preview');
      const activeThumbnail = preview?.querySelector<HTMLImageElement>(
        '.c-modal-portrait-preview__item[data-active="true"] img',
      );
      expect(preview).toHaveAttribute('data-presentation', 'stack');
      expect(activeThumbnail?.src).toContain('portrait-100.image');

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
      expect(document.querySelector('.c-modal-portrait-preview')).toBeInTheDocument();

      act(() => {
        vi.advanceTimersByTime(TAP_PREVIEW_DURATION_MS);
      });
      expect(document.querySelector('.c-modal-portrait-preview'))
        .toHaveAttribute('data-state', 'exiting');

      finishPreviewExit();
      expect(document.querySelector('.c-modal-portrait-preview')).not.toBeInTheDocument();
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

      expect(document.querySelector('.c-modal-portrait-preview')).not.toBeInTheDocument();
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
      const preview = document.querySelector('.c-modal-portrait-preview');
      const activeThumbnail = preview?.querySelector<HTMLImageElement>(
        '.c-modal-portrait-preview__item[data-active="true"] img',
      );
      expect(preview).toBeInTheDocument();
      expect(activeThumbnail?.src).toContain('portrait-3.image');

      fireEvent.pointerLeave(group, { pointerType: 'mouse' });
      expect(document.querySelector('.c-modal-portrait-preview'))
        .toHaveAttribute('data-state', 'exiting');

      fireEvent.pointerEnter(screen.getByRole('button', { name: '第 2 张立绘' }), {
        pointerType: 'mouse',
      });
      const resumedPreview = document.querySelector('.c-modal-portrait-preview');
      expect(resumedPreview).toHaveAttribute('data-state', 'visible');
      expect(resumedPreview?.querySelector<HTMLImageElement>('[data-active="true"] img')?.src)
        .toContain('portrait-1.image');

      // A late event from the canceled exit cannot unmount the new preview.
      finishPreviewExit();
      expect(document.querySelector('.c-modal-portrait-preview'))
        .toHaveAttribute('data-state', 'visible');

      fireEvent.pointerLeave(group, { pointerType: 'mouse' });
      finishPreviewExit();
      expect(document.querySelector('.c-modal-portrait-preview')).not.toBeInTheDocument();
    });

    it('drops an index preview whose variant is no longer active', () => {
      const { rerender } = renderControls();
      fireEvent.pointerEnter(screen.getByRole('button', { name: '第 3 张立绘' }), {
        pointerType: 'mouse',
      });
      expect(document.querySelector('.c-modal-portrait-preview')).toBeInTheDocument();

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
      expect(document.querySelector('.c-modal-portrait-preview')).not.toBeInTheDocument();
    });
  });
});
