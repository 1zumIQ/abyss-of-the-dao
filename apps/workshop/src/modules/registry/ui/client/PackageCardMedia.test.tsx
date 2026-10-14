/** @vitest-environment jsdom */
/* eslint-disable @next/next/no-img-element -- This img is the Image adapter test double. */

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

vi.mock('#workshop/image', () => ({
  Image: ({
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
        data-testid="mock-image"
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
    const image = view.getByTestId('mock-image');

    expect(image).toHaveAttribute('alt', '');
    expect(image.hidden).toBe(false);

    fireEvent.error(image);

    expect(image.hidden).toBe(true);
    expect(view.container.querySelector('svg')).not.toBeNull();
  });

  it('renders a decorative placeholder without repeating the title text', () => {
    const title = '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十';
    const view = render(
      <PackageCardMedia
        packageId="dlc:daoyuan.title_only"
        thumbnail={null}
        title={title}
      />,
    );

    expect(view.queryByTestId('mock-image')).toBeNull();
    const placeholder = view.container.querySelector('svg');
    expect(placeholder).not.toBeNull();
    // The card heading carries the full title; the image placeholder shows only its monogram.
    expect(placeholder?.textContent).toBe('一');
  });
});
