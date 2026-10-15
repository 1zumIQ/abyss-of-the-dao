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
    blurDataURL: _blurDataURL,
    fill: _fill,
    placeholder: _placeholder,
    quality: _quality,
    sizes: _sizes,
    ...imageProps
  }: MockImageProps) => (
      <img
        {...imageProps}
        alt={alt}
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
    const image = view.getByAltText('');

    expect(image).toBeVisible();

    fireEvent.error(image);

    expect(image).not.toBeVisible();
  });

  it('does not render a broken image when no thumbnail exists', () => {
    const title = '一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十一二三四五六七八九十';
    const view = render(
      <PackageCardMedia
        packageId="dlc:daoyuan.title_only"
        thumbnail={null}
        title={title}
      />,
    );

    expect(view.queryByAltText('')).not.toBeInTheDocument();
  });
});
