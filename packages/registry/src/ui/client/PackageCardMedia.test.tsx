/** @vitest-environment jsdom */

import { fireEvent, render } from '@testing-library/react';
import { forwardRef, type ReactNode } from 'react';
import { describe, expect, it } from 'vitest';

import type { ImageProps } from '@daoyuan/ui/image';
import { ImageAdapterProvider } from '@daoyuan/ui/image/client';

import {
  PackageCardMedia,
  PackageHeroCover,
} from './PackageCardMedia';

const TestImage = forwardRef<HTMLImageElement, ImageProps>(function TestImage({
  alt,
  blurDataURL: _blurDataURL,
  fill: _fill,
  placeholder: _placeholder,
  quality: _quality,
  sizes: _sizes,
  ...imageProps
}, ref) {
  return (
    <img
      {...imageProps}
      ref={ref}
      alt={alt}
    />
  );
});

const imageAdapter = Object.freeze({
  Image: TestImage,
  getImageRequest: ({ src }: Readonly<{ src: string }>) => ({ src }),
});

function ImageAdapterWrapper({ children }: Readonly<{ children: ReactNode }>) {
  return <ImageAdapterProvider adapter={imageAdapter}>{children}</ImageAdapterProvider>;
}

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
      { wrapper: ImageAdapterWrapper },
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
      { wrapper: ImageAdapterWrapper },
    );

    expect(view.queryByAltText('')).not.toBeInTheDocument();
  });

  it('sets the release version on the placeholder art', () => {
    const view = render(
      <PackageCardMedia
        packageId="mod:qingfeng.cloud_sect"
        seal="清"
        thumbnail={null}
        title="青云宗扩展包"
        version="1.2.0"
      />,
      { wrapper: ImageAdapterWrapper },
    );

    expect(view.getByText('v1.2.0')).toBeVisible();
  });

  it('draws the hero placeholder without card marks', () => {
    const view = render(
      <PackageHeroCover
        cover={{ status: 'ready', thumbnail: null }}
        packageId="mod:qingfeng.cloud_sect"
        title="青云宗扩展包"
      />,
      { wrapper: ImageAdapterWrapper },
    );

    expect(view.queryByAltText('')).not.toBeInTheDocument();
    expect(view.queryByText(/^v\d/)).not.toBeInTheDocument();
  });
});
