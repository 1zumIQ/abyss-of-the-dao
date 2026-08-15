import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PortraitAsset } from '@daoyuan/catalog/character/domain';

import { CrossfadingPortraitImage } from './CrossfadingPortraitImage';

function portrait(name: string): PortraitAsset {
  const url = `https://assets.example/characters/images/v1/${name}.webp`;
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

function leavingLayerFor(container: HTMLElement, source: PortraitAsset) {
  return [...container.querySelectorAll<HTMLElement>('[aria-hidden="true"]')]
    .find((element) => element.querySelector(`img[src="${source.url}"]`)) ?? null;
}

describe('CrossfadingPortraitImage', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('keeps only the latest outgoing portrait during a rapid switch', () => {
    vi.useFakeTimers();
    const { container, rerender } = render(renderPortrait(first));

    rerender(renderPortrait(second));
    expect(leavingLayerFor(container, first)).not.toBeNull();

    rerender(renderPortrait(third));
    expect(container.querySelector(`img[src="${first.url}"]`)).not.toBeInTheDocument();
    const leaving = leavingLayerFor(container, second);
    expect(leaving).not.toBeNull();
    expect(screen.getByRole('img', { name: '测试立绘' })).toHaveAttribute('src', third.url);

    // React selects the WebKit-prefixed event in jsdom's style environment.
    fireEvent(leaving!, new Event('webkitAnimationEnd', { bubbles: true }));

    expect(container.querySelector(`img[src="${second.url}"]`)).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: '测试立绘' })).toHaveAttribute('src', third.url);
  });
});
