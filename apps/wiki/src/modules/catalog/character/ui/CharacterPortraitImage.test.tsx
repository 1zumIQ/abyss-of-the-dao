import { createRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { CharacterPortraitHandoff } from './CharacterPortraitHandoff';
import { CharacterPortraitImage } from './CharacterPortraitImage';

const nextImageMock = vi.hoisted(() => vi.fn());

vi.mock('next/image', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: React.forwardRef<HTMLImageElement, {
      src: string;
      alt: string;
      className?: string;
      unoptimized?: boolean;
      onError?: React.ReactEventHandler<HTMLImageElement>;
      onLoad?: React.ReactEventHandler<HTMLImageElement>;
    }>(function MockNextImage(props, ref) {
      nextImageMock(props);
      const src = props.unoptimized && props.src.startsWith('/')
        ? `${props.src}${props.src.includes('?') ? '&' : '?'}dpl=production`
        : props.src;
      return React.createElement('img', {
        ref,
        src,
        alt: props.alt,
        className: props.className,
        onError: props.onError,
        onLoad: props.onLoad,
      });
    }),
  };
});

const portrait = {
  url: 'https://cdn.daoyuan.mayuworld.com/characters/images/v1/lin.webp',
  width: 1024,
  height: 1536,
  blurDataURL: 'data:image/webp;base64,UklGRg==',
};

describe('CharacterPortraitImage', () => {
  beforeEach(() => {
    nextImageMock.mockReset();
  });

  it('uses responsive WebP thumbnail delivery with an exact quality and sizes hint', () => {
    render(
      <CharacterPortraitImage
        portrait={portrait}
        delivery="thumbnail"
        sizes="(max-width: 40rem) 50vw, 12rem"
        coverAspectRatio={2 / 3}
        alt="林若悠"
        loading="lazy"
      />,
    );

    expect(nextImageMock).toHaveBeenCalledWith(expect.objectContaining({
      src: portrait.url,
      width: 1024,
      height: 1536,
      quality: 75,
      sizes: '(max-width: 40rem) 50vw, 12rem',
      placeholder: 'blur',
      blurDataURL: portrait.blurDataURL,
      loading: 'lazy',
    }));
    expect(nextImageMock.mock.calls[0]?.[0]).not.toHaveProperty('unoptimized');
  });

  it('requests enough source pixels when a wide image covers a narrow container', () => {
    render(
      <CharacterPortraitImage
        portrait={{
          ...portrait,
          width: 1600,
          height: 900,
        }}
        delivery="thumbnail"
        sizes="(max-width: 40rem) 50vw, 12rem"
        coverAspectRatio={2 / 3}
        alt="南可熙"
      />,
    );

    expect(nextImageMock).toHaveBeenCalledWith(expect.objectContaining({
      sizes: '(max-width: 40rem) calc(50vw * 2.666667), calc(12rem * 2.666667)',
    }));
  });

  it('serves the original URL unoptimized without a placeholder', () => {
    const ref = createRef<HTMLImageElement>();
    const onLoad = vi.fn();
    const originalPortrait = {
      ...portrait,
      url: 'https://cdn.daoyuan.mayuworld.com/characters/images/v1/handoff.webp',
    };
    const { unmount } = render(
      <CharacterPortraitImage
        ref={ref}
        portrait={originalPortrait}
        delivery="original"
        alt="林若悠"
        loading="eager"
        fetchPriority="high"
        onLoad={onLoad}
      />,
    );

    expect(nextImageMock).toHaveBeenCalledWith(expect.objectContaining({
      src: originalPortrait.url,
      unoptimized: true,
      loading: 'eager',
      fetchPriority: 'high',
    }));
    expect(nextImageMock.mock.calls[0]?.[0]).not.toHaveProperty('quality');
    expect(nextImageMock.mock.calls[0]?.[0]).not.toHaveProperty('sizes');
    expect(nextImageMock.mock.calls[0]?.[0]).not.toHaveProperty('placeholder');
    expect(nextImageMock.mock.calls[0]?.[0]).not.toHaveProperty('blurDataURL');
    expect(ref.current).toBe(screen.getByRole('img', { name: '林若悠' }));

    fireEvent.load(ref.current!);
    expect(onLoad).toHaveBeenCalledOnce();

    unmount();
    nextImageMock.mockClear();
    render(
      <CharacterPortraitImage
        portrait={originalPortrait}
        delivery="original"
        alt="林若悠"
      />,
    );

    expect(nextImageMock).toHaveBeenCalledWith(expect.objectContaining({
      src: originalPortrait.url,
      unoptimized: true,
    }));
    expect(nextImageMock.mock.calls[0]?.[0]).not.toHaveProperty('placeholder');
    expect(nextImageMock.mock.calls[0]?.[0]).not.toHaveProperty('blurDataURL');
  });

  it('preserves the browser-resolved thumbnail URL during the modal handoff', async () => {
    const handoffPortrait = {
      ...portrait,
      url: 'https://cdn.daoyuan.mayuworld.com/characters/images/v1/deployment-handoff.webp',
    };
    const optimizedUrl = new URL(
      '/_next/image?url=deployment-handoff.webp&w=640&q=75',
      window.location.href,
    ).href;
    const thumbnailRender = render(
      <CharacterPortraitImage
        portrait={handoffPortrait}
        delivery="thumbnail"
        sizes="12rem"
        alt="林若悠"
      />,
    );
    const thumbnail = screen.getByRole('img', { name: '林若悠' });
    Object.defineProperty(thumbnail, 'currentSrc', {
      configurable: true,
      value: optimizedUrl,
    });
    await act(async () => {
      fireEvent.load(thumbnail);
    });
    thumbnailRender.unmount();

    const { container } = render(
      <CharacterPortraitHandoff
        portrait={handoffPortrait}
        alt="林若悠"
      />,
    );

    expect(container.querySelector('.c-character-portrait-handoff__thumbnail')).toHaveAttribute(
      'src',
      optimizedUrl,
    );
  });

  it('uses fill without inventing a blur placeholder for migrated history', () => {
    render(
      <CharacterPortraitImage
        portrait={{ url: portrait.url }}
        delivery="thumbnail"
        sizes="3.5rem"
        alt="林若悠"
      />,
    );

    expect(nextImageMock).toHaveBeenCalledWith(expect.objectContaining({
      fill: true,
      quality: 75,
      sizes: '3.5rem',
    }));
    expect(nextImageMock.mock.calls[0]?.[0]).not.toHaveProperty('placeholder');
    expect(nextImageMock.mock.calls[0]?.[0]).not.toHaveProperty('blurDataURL');
  });

  it('shows a text avatar when the source is absent or fails to load', () => {
    const { rerender } = render(
      <CharacterPortraitImage
        portrait={undefined}
        delivery="original"
        alt="林若悠"
      />,
    );
    expect(screen.getByRole('img', { name: '林若悠' })).toHaveTextContent('林若');

    rerender(
      <CharacterPortraitImage
        portrait={portrait}
        delivery="original"
        alt="林若悠"
      />,
    );
    fireEvent.error(screen.getByRole('img', { name: '林若悠' }));
    expect(screen.getByRole('img', { name: '林若悠' })).toHaveTextContent('林若');
  });
});
