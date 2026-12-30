// @vitest-environment jsdom

import { forwardRef, type ReactNode } from 'react';
import { fireEvent, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ImageProps, ImageRequestOptions } from '@daoyuan/ui/image';
import { createImageAdapter, ImageAdapterProvider } from '@daoyuan/ui/image/client';
import { createImageComponents, useImageComponents } from '@daoyuan/ui/image/components';
import { decodedImageHandoffFor, recordDecodedImageHandoff } from '@daoyuan/ui/image/handoff';

const ResourceImage = forwardRef<HTMLImageElement, ImageProps>(function ResourceImage({
  alt,
  fill: _fill,
  unoptimized: _unoptimized,
  placeholder: _placeholder,
  blurDataURL: _blurDataURL,
  priority: _priority,
  preload: _preload,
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
  it('forgets older thumbnails during long sessions and keeps newly decoded replacements', () => {
    for (let index = 0; index < 1_000; index += 1) {
      recordDecodedImageHandoff(`/source/${index}`, `/thumbnail/${index}`);
      recordDecodedImageHandoff('/current', `/current/${index}`);
    }
    expect(decodedImageHandoffFor('/source/0')).toBeUndefined();
    expect(decodedImageHandoffFor('/source/999')).toBe('/thumbnail/999');
    expect(decodedImageHandoffFor('/current')).toBe('/current/999');
  });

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

    expect(screen.getByRole('img', { name: '南可熙' })).toHaveAttribute('src', portrait.url);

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

  it.each([
    ['a lazy image that its box does not crop', { loading: 'lazy' }, 'auto, 12rem'],
    ['an eager one', { loading: 'eager' }, '12rem'],
    ['one that is wider than its box', { loading: 'lazy', source: { ...portrait, width: 1_536 } }, 'calc(12rem * 1.5)'],
  ] as const)('leaves the width to the layout only where that knows it: %s', (_, props, sizes) => {
    render(<ThumbnailImage source={portrait} sizes="12rem" coverAspectRatio={2 / 3} alt="林若悠" {...props} />);
    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('sizes', sizes);
  });

  it('keeps the sizes of an image that is there as its card moves into the first row', () => {
    const image = (loading: 'lazy' | 'eager') => <ThumbnailImage source={portrait} sizes="12rem" coverAspectRatio={2 / 3} alt="林若悠" loading={loading} />;
    const { rerender } = render(image('lazy'));
    const before = screen.getByRole('img', { name: '林若悠' }).getAttribute('sizes');
    rerender(image('eager'));
    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('sizes', before);
  });

  it('loads thumbnail and original in parallel, then reports the original load', () => {
    const onLoad = vi.fn();
    const onPresentationReady = vi.fn();
    render(
      <ProgressiveImage
        source={portrait}
        alt="林若悠"
        fallback={<span>林若</span>}
        loadingFallback={<span>正在加载</span>}
        onPresentationReady={onPresentationReady}
        onLoad={onLoad}
      />,
    );

    const thumbnail = screen.getByAltText('');
    const original = screen.getByRole('img', { name: '林若悠' });
    expect(thumbnail).toHaveAttribute('src', `${portrait.url}?thumb=256`);
    expect(original).toHaveAttribute('src', portrait.url);
    expect(screen.getByText('正在加载')).toBeInTheDocument();

    fireEvent.load(thumbnail);
    expect(screen.queryByText('正在加载')).not.toBeInTheDocument();
    expect(onPresentationReady).toHaveBeenCalledOnce();

    fireEvent.load(original);
    expect(onPresentationReady).toHaveBeenCalledOnce();
    expect(onLoad).toHaveBeenCalledOnce();
  });

  it('can present the decoded backing before starting the original image', () => {
    const { rerender } = render(
      <ProgressiveImage
        source={portrait}
        alt="林若悠"
        deferOriginal
      />,
    );

    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute(
      'src',
      `${portrait.url}?thumb=256`,
    );
    expect(screen.getAllByRole('img', { name: '林若悠' })).toHaveLength(1);

    rerender(<ProgressiveImage source={portrait} alt="林若悠" />);

    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('src', portrait.url);
  });

  it('starts the original when a deferred backing cannot load', () => {
    const failedBackingPortrait = {
      ...portrait,
      url: `${portrait.url}?deferred-backing-error`,
    };
    render(
      <ProgressiveImage
        source={failedBackingPortrait}
        alt="林若悠"
        deferOriginal
      />,
    );

    fireEvent.error(screen.getByRole('img', { name: '林若悠' }));

    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute(
      'src',
      failedBackingPortrait.url,
    );
  });

  it('hands an already decoded thumbnail to the progressive image while the original loads', () => {
    const onPresentationReady = vi.fn();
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
        onPresentationReady={onPresentationReady}
      />,
    );

    const modalThumbnail = screen.getByAltText('');
    expect(modalThumbnail).toHaveAttribute('src', resolvedThumbnailUrl);
    expect(screen.queryByText('正在加载')).not.toBeInTheDocument();
    expect(onPresentationReady).not.toHaveBeenCalled();
    fireEvent.load(modalThumbnail);
    expect(onPresentationReady).toHaveBeenCalledOnce();
  });

  it('starts the complete progressive lifecycle again when the source changes', () => {
    const nextPortrait = { ...portrait, url: `${portrait.url}?female` };
    const { rerender } = render(
      <ProgressiveImage source={portrait} alt="韩立" fallback={<span>韩立</span>} />,
    );

    fireEvent.load(screen.getByRole('img', { name: '韩立' }));

    rerender(
      <ProgressiveImage
        source={nextPortrait}
        handoff={{ sourceUrl: portrait.url, resourceUrl: '/stale-thumbnail.webp' }}
        alt="韩立"
        fallback={<span>韩立</span>}
      />,
    );

    expect(screen.getByAltText('')).toHaveAttribute(
      'src',
      `${nextPortrait.url}?thumb=256`,
    );
  });

  it('reuses a recorded thumbnail with its blur instead of showing the loading skeleton', () => {
    const recordedPortrait = { ...portrait, url: `${portrait.url}?recorded` };
    recordDecodedImageHandoff(recordedPortrait.url, '/decoded-thumbnail.webp');

    render(
      <ProgressiveImage
        source={recordedPortrait}
        alt="林若悠"
        loadingFallback={<span>正在加载</span>}
      />,
    );

    const thumbnail = screen.getByAltText('');
    expect(thumbnail).toHaveAttribute('src', '/decoded-thumbnail.webp');
    expect(screen.queryByText('正在加载')).not.toBeInTheDocument();
  });

  it('keeps the displayed thumbnail when another view decodes a different size', () => {
    const source = { ...portrait, url: `${portrait.url}?sizes` };
    const view = (alt: string) => <ProgressiveImage source={source} alt={alt} deferOriginal />;
    const { rerender } = render(view('林若悠'));
    const thumbnail = screen.getByRole('img', { name: '林若悠' });
    const displayed = thumbnail.getAttribute('src');
    fireEvent.load(thumbnail);

    recordDecodedImageHandoff(source.url, '/avatar.webp');
    rerender(view('林若悠 · 1'));

    expect(screen.getByRole('img', { name: '林若悠 · 1' })).toHaveAttribute('src', displayed);
  });

  it('waits for the current image before replacing a portrait with a previously seen thumbnail', () => {
    const source = { ...portrait, url: `${portrait.url}?revisit`, blurDataURL: '' };
    recordDecodedImageHandoff(source.url, '/revisit.webp');
    const ready = vi.fn();
    render(
      <ProgressiveImage
        source={source}
        alt="白薇"
        deferOriginal
        onPresentationReady={ready}
        loadingFallback={<span>正在加载</span>}
      />,
    );

    expect(ready).not.toHaveBeenCalled();
    expect(screen.getByText('正在加载')).toBeInTheDocument();
    fireEvent.load(screen.getByRole('img', { name: '白薇' }));
    expect(screen.queryByText('正在加载')).not.toBeInTheDocument();
    expect(ready).toHaveBeenCalledOnce();
  });

  it('shares one component set across the views under an adapter', () => {
    const adapter = createImageAdapter();
    const wrapper = ({ children }: Readonly<{ children: ReactNode }>) => (
      <ImageAdapterProvider adapter={adapter}>{children}</ImageAdapterProvider>
    );
    const first = renderHook(() => useImageComponents(), { wrapper });
    const second = renderHook(() => useImageComponents(), { wrapper });
    const unbound = renderHook(() => useImageComponents());

    expect(second.result.current).toBe(first.result.current);
    expect(unbound.result.current.ThumbnailImage).not.toBe(first.result.current.ThumbnailImage);
  });
});
