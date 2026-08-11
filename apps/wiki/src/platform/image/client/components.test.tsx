/* eslint-disable @next/next/no-img-element -- The img is a low-level Image test double. */

import { forwardRef } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ImageProps, ImageRequestOptions } from '@daoyuan/ui/image';
import { createImageComponents } from '@daoyuan/ui/image/components';
import { recordDecodedImageHandoff } from '@daoyuan/ui/image/handoff';

const imageRender = vi.fn();

const ResourceImage = forwardRef<HTMLImageElement, ImageProps>(function ResourceImage({
  alt,
  fill,
  quality,
  unoptimized,
  placeholder,
  blurDataURL,
  priority: _priority,
  preload: _preload,
  ...imageProps
}, ref) {
  imageRender({
    ...imageProps,
    alt,
    fill,
    quality,
    unoptimized,
    placeholder,
    blurDataURL,
  });
  return (
    <img
      {...imageProps}
      ref={ref}
      alt={alt}
      data-blur-data-url={blurDataURL}
      data-fill={String(fill)}
      data-placeholder={placeholder}
      data-quality={quality}
      data-unoptimized={String(unoptimized)}
    />
  );
});

const thumbnailRequest = vi.fn(({ src, width }: ImageRequestOptions) => ({
  src: `${src}?thumb=${width}`,
  srcSet: `${src}?thumb=${width} 1x`,
}));

const { ProgressiveImage, ThumbnailImage } = createImageComponents(
  ResourceImage,
  thumbnailRequest,
);

const portrait = {
  url: 'https://cdn.daoyuan.mayuworld.com/characters/images/v1/lin.webp',
  width: 1_024,
  height: 1_536,
  blurDataURL: 'data:image/webp;base64,UklGRg==',
};

describe('shared image components', () => {
  it('loads one responsive thumbnail resource and owns its fallback', () => {
    const { rerender } = render(
      <ThumbnailImage
        source={{ ...portrait, width: 1_600, height: 900 }}
        sizes="(max-width: 40rem) 50vw, 12rem"
        coverAspectRatio={2 / 3}
        alt="南可熙"
        fallback={<span>南可</span>}
      />,
    );

    expect(imageRender).toHaveBeenLastCalledWith(expect.objectContaining({
      src: portrait.url,
      width: 1_600,
      height: 900,
      quality: 75,
      sizes: '(max-width: 40rem) calc(50vw * 2.666667), calc(12rem * 2.666667)',
      placeholder: 'blur',
      blurDataURL: portrait.blurDataURL,
    }));

    fireEvent.error(screen.getByRole('img', { name: '南可熙' }));
    expect(screen.getByText('南可')).toBeInTheDocument();

    rerender(
      <ThumbnailImage
        source={{ ...portrait, url: `${portrait.url}?next` }}
        sizes="12rem"
        alt="南可熙"
        fallback={<span>南可</span>}
      />,
    );
    expect(screen.getByRole('img', { name: '南可熙' })).toHaveAttribute(
      'src',
      `${portrait.url}?next`,
    );
  });

  it('loads thumbnail and original in parallel, then removes the thumbnail after original load', () => {
    const onLoad = vi.fn();
    render(
      <ProgressiveImage
        source={portrait}
        alt="林若悠"
        fallback={<span>林若</span>}
        loadingFallback={<span>正在加载</span>}
        onLoad={onLoad}
      />,
    );

    const thumbnail = document.querySelector<HTMLImageElement>(
      '[data-image-layer="thumbnail"]',
    );
    const original = screen.getByRole('img', { name: '林若悠' });
    expect(thumbnailRequest).toHaveBeenCalledWith({
      src: portrait.url,
      width: 256,
      height: 384,
    });
    expect(thumbnail).toHaveAttribute('src', `${portrait.url}?thumb=256`);
    expect(thumbnail).toHaveAttribute('width', '256');
    expect(thumbnail).toHaveAttribute('height', '384');
    expect(original).toHaveAttribute('src', portrait.url);
    expect(original).toHaveAttribute('data-unoptimized', 'true');
    expect(original).toHaveStyle({ opacity: '0' });
    expect(screen.getByText('正在加载')).toBeInTheDocument();

    fireEvent.load(thumbnail!);
    expect(screen.queryByText('正在加载')).not.toBeInTheDocument();
    expect(document.querySelector('[data-image-layer="thumbnail"]')).toBeInTheDocument();

    fireEvent.load(original);
    expect(onLoad).toHaveBeenCalledOnce();
    expect(document.querySelector('[data-image-layer="thumbnail"]')).not.toBeInTheDocument();
    expect(original).not.toHaveStyle({ opacity: '0' });
  });

  it('can keep a decoded thumbnail as a stable backing layer after the original loads', () => {
    render(
      <ProgressiveImage
        source={portrait}
        alt="林若悠"
        preserveThumbnail
      />,
    );

    const thumbnail = document.querySelector<HTMLImageElement>(
      '[data-image-layer="thumbnail"]',
    );
    const original = screen.getByRole('img', { name: '林若悠' });

    fireEvent.load(thumbnail!);
    fireEvent.load(original);

    expect(document.querySelector('[data-image-layer="thumbnail"]')).toBe(thumbnail);
    expect(original).not.toHaveStyle({ opacity: '0' });
  });

  it('hands an already decoded thumbnail to the progressive image while the original loads', () => {
    const handoffPortrait = {
      ...portrait,
      url: `${portrait.url}?handoff`,
    };
    const resolvedThumbnailUrl = '/_next/image?url=lin.webp&w=1200&q=75';
    const thumbnailRender = render(
      <ThumbnailImage source={handoffPortrait} sizes="12rem" alt="林若悠" />,
    );
    const galleryThumbnail = screen.getByRole('img', { name: '林若悠' }) as HTMLImageElement;
    Object.defineProperty(galleryThumbnail, 'currentSrc', {
      configurable: true,
      value: resolvedThumbnailUrl,
    });
    const handoff = {
      sourceUrl: handoffPortrait.url,
      resourceUrl: galleryThumbnail.currentSrc,
    };
    thumbnailRender.unmount();

    render(
      <ProgressiveImage
        source={handoffPortrait}
        handoff={handoff}
        alt="林若悠"
        loadingFallback={<span>正在加载</span>}
      />,
    );

    const modalThumbnail = document.querySelector<HTMLImageElement>(
      '[data-image-layer="thumbnail"]',
    );
    expect(modalThumbnail).toHaveAttribute('src', resolvedThumbnailUrl);
    expect(modalThumbnail).toHaveAttribute('data-unoptimized', 'true');
    expect(modalThumbnail).not.toHaveAttribute('data-placeholder', 'blur');
    expect(modalThumbnail).not.toHaveAttribute('data-blur-data-url');
    expect(screen.queryByText('正在加载')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: '林若悠' })).toHaveStyle({ opacity: '0' });

    fireEvent.load(modalThumbnail!);
    expect(document.querySelector('[data-image-layer="thumbnail"]')).toHaveAttribute(
      'src',
      resolvedThumbnailUrl,
    );

    fireEvent.load(screen.getByRole('img', { name: '林若悠' }));
    expect(document.querySelector('[data-image-layer="thumbnail"]')).toBe(modalThumbnail);
    expect(screen.getByRole('img', { name: '林若悠' })).not.toHaveStyle({ opacity: '0' });
  });

  it('starts the complete progressive lifecycle again when the source changes', () => {
    const nextPortrait = { ...portrait, url: `${portrait.url}?female` };
    const { rerender } = render(
      <ProgressiveImage source={portrait} alt="韩立" fallback={<span>韩立</span>} />,
    );

    fireEvent.load(screen.getByRole('img', { name: '韩立' }));
    expect(document.querySelector('[data-image-layer="thumbnail"]')).not.toBeInTheDocument();

    rerender(
      <ProgressiveImage
        source={nextPortrait}
        handoff={{ sourceUrl: portrait.url, resourceUrl: '/stale-thumbnail.webp' }}
        alt="韩立"
        fallback={<span>韩立</span>}
      />,
    );

    expect(document.querySelector('[data-image-layer="thumbnail"]')).toHaveAttribute(
      'src',
      `${nextPortrait.url}?thumb=256`,
    );
    expect(screen.getByRole('img', { name: '韩立' })).toHaveStyle({ opacity: '0' });
  });

  it('reuses a recorded decoded thumbnail as handoff without the blur placeholder', () => {
    const recordedPortrait = { ...portrait, url: `${portrait.url}?recorded` };
    recordDecodedImageHandoff(recordedPortrait.url, '/decoded-thumbnail.webp');

    render(
      <ProgressiveImage
        source={recordedPortrait}
        alt="林若悠"
        loadingFallback={<span>正在加载</span>}
      />,
    );

    const thumbnail = document.querySelector<HTMLImageElement>(
      '[data-image-layer="thumbnail"]',
    );
    expect(thumbnail).toHaveAttribute('src', '/decoded-thumbnail.webp');
    expect(thumbnail).toHaveAttribute('data-unoptimized', 'true');
    expect(thumbnail).not.toHaveAttribute('data-placeholder', 'blur');
    expect(thumbnail).not.toHaveAttribute('data-blur-data-url');
    expect(screen.queryByText('正在加载')).not.toBeInTheDocument();
    expect(screen.getByRole('img', { name: '林若悠' })).toHaveStyle({ opacity: '0' });
  });
});
