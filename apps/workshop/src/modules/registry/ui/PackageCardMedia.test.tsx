/** @vitest-environment jsdom */
/* eslint-disable @next/next/no-img-element -- This img is the next/image test double. */

import { fireEvent, render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';

import {
  PackageCardMedia,
} from './PackageCardMedia';

type MockImageProps = ComponentProps<'img'> & Readonly<{
  blurDataURL?: string;
  fill?: boolean;
  placeholder?: string;
  quality?: number;
  sizes?: string;
}>;

vi.mock('next/image', () => ({
  default: ({
    alt,
    blurDataURL,
    fill,
    placeholder,
    quality,
    sizes,
    ...imageProps
  }: MockImageProps) => (
      <img
        {...imageProps}
        alt={alt}
        data-blur-data-url={blurDataURL}
        data-fill={String(fill)}
        data-testid="mock-next-image"
        data-placeholder={placeholder}
        data-quality={quality}
        data-sizes={sizes}
      />
  ),
}));

const thumbnail = Object.freeze({
  url: 'https://assets.example/packages/018f0000-0000-7000-8000-000000000001/releases/1.0.0/assets/a.webp',
  width: 1_600,
  height: 900,
  blurDataURL: 'data:image/webp;base64,AAAA',
});

describe('PackageCardMedia', () => {
  it('falls back after an image load error', () => {
    const view = render(
      <PackageCardMedia
        packageId="dlc:daoyuan.snow"
        thumbnail={thumbnail}
        title="Snow"
      />,
    );
    const image = view.getByTestId('mock-next-image');

    expect(image).toHaveAttribute('alt', '');
    expect(image.hidden).toBe(false);

    fireEvent.error(image);

    expect(image.hidden).toBe(true);
    expect(view.container.querySelector('svg')).not.toBeNull();
  });

  it('renders only two bounded title lines when no release image exists', () => {
    const view = render(
      <PackageCardMedia
        packageId="dlc:daoyuan.title_only"
        thumbnail={null}
        title="一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十"
      />,
    );
    const lines = [...view.container.querySelectorAll('tspan')];

    expect(view.queryByTestId('mock-next-image')).toBeNull();
    expect(lines).toHaveLength(2);
    expect(lines[1]?.textContent).toMatch(/…$/u);
  });
});
