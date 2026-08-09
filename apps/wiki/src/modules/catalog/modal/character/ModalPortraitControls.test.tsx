import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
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
});
