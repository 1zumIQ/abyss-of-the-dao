/** @vitest-environment jsdom */
/* eslint-disable @next/next/no-img-element -- This img is the next/image test double. */

import { fireEvent, render } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  PACKAGE_CARD_IMAGE_SIZES,
  PackageCardMedia,
} from './PackageCardMedia';

type MockImageProps = ComponentProps<'img'> & Readonly<{
  blurDataURL?: string;
  fill?: boolean;
  placeholder?: string;
  quality?: number;
  sizes?: string;
}>;

const mockedImage = vi.hoisted(() => ({
  props: null as MockImageProps | null,
}));

vi.mock('next/image', () => ({
  default: ({
    alt,
    blurDataURL,
    fill,
    placeholder,
    quality,
    sizes,
    ...imageProps
  }: MockImageProps) => {
    mockedImage.props = {
      ...imageProps,
      alt,
      blurDataURL,
      fill,
      placeholder,
      quality,
      sizes,
    };
    return (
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
    );
  },
}));

const thumbnail = Object.freeze({
  url: 'https://assets.example/packages/018f0000-0000-7000-8000-000000000001/releases/1.0.0/assets/a.webp',
  width: 1_600,
  height: 900,
  blurDataURL: 'data:image/webp;base64,AAAA',
});

describe('PackageCardMedia', () => {
  beforeEach(() => {
    mockedImage.props = null;
  });

  it('uses the optimized public image contract and falls back after a load error', () => {
    const view = render(
      <PackageCardMedia
        packageId="dlc:daoyuan.snow"
        thumbnail={thumbnail}
        title="Snow"
      />,
    );
    const image = view.getByTestId('mock-next-image');

    expect(mockedImage.props).toMatchObject({
      src: thumbnail.url,
      alt: '',
      fill: true,
      quality: 75,
      placeholder: 'blur',
      blurDataURL: thumbnail.blurDataURL,
      sizes: PACKAGE_CARD_IMAGE_SIZES,
    });
    expect(mockedImage.props).not.toHaveProperty('unoptimized');
    expect(mockedImage.props).not.toHaveProperty('preload');
    expect(mockedImage.props).not.toHaveProperty('loading');
    expect(mockedImage.props).not.toHaveProperty('fetchPriority');
    expect(PACKAGE_CARD_IMAGE_SIZES).toBe(
      '(min-width: 64rem) '
      + 'calc((min(76rem, 100vw - 2 * clamp(1rem, 3vw, 2rem)) - 2rem) / 3), '
      + '(min-width: 40rem) '
      + 'calc((100vw - 2 * clamp(1rem, 3vw, 2rem) - 1rem) / 2), '
      + 'calc(100vw - 2 * clamp(1rem, 3vw, 2rem))',
    );

    expect(image.hidden).toBe(false);

    fireEvent.error(image);

    expect(image.hidden).toBe(true);
    expect(view.container.querySelector('svg.c-pub-card-media__placeholder'))
      .not.toBeNull();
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
    expect(lines[0]?.textContent).toHaveLength(18);
    expect(lines[1]?.textContent).toHaveLength(19);
    expect(lines[1]?.textContent).toMatch(/…$/u);
  });
});
