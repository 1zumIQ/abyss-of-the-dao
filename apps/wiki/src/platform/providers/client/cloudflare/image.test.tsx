import { createRef } from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { getImageRequest, Image } from './image';
import { decodedImageHandoffFor } from '@daoyuan/ui/image/handoff';

const portraitUrl = [
  'https://assets.example/characters/images/v1/',
  '%E6%9E%97%E8%8B%A5%E6%82%A0.image.0123456789.webp',
].join('');
const alternatePortraitUrl = portraitUrl.replace('0123456789', 'abcdef0123');

function srcsetEntries(image: HTMLImageElement): readonly URL[] {
  return (image.getAttribute('srcset') ?? '')
    .split(',')
    .map((entry) => entry.trim().split(/\s+/u)[0])
    .filter((url): url is string => Boolean(url))
    .map((url) => new URL(url, window.location.href));
}

function renderedImage(name: string): HTMLImageElement {
  const image = screen.getByRole('img', { name });
  if (!(image instanceof HTMLImageElement)) {
    throw new TypeError('Expected an HTML image element.');
  }
  return image;
}

describe('Cloudflare image adapter', () => {
  it('settles a decoded image that completed before its load handler mounted', async () => {
    const complete = vi.spyOn(HTMLImageElement.prototype, 'complete', 'get')
      .mockReturnValue(true);
    const naturalWidth = vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get')
      .mockReturnValue(64);
    const onLoad = vi.fn();

    try {
      render(
        <Image
          src={portraitUrl}
          alt="林若悠"
          width={1024}
          height={1536}
          placeholder="blur"
          blurDataURL="data:image/webp;base64,UklGRg=="
          onLoad={onLoad}
        />,
      );
      const image = renderedImage('林若悠');

      await waitFor(() => {
        expect(onLoad).toHaveBeenCalledOnce();
      });
      expect(image.style.backgroundImage).toBe('');

      fireEvent.load(image);
      await act(async () => undefined);
      expect(onLoad).toHaveBeenCalledOnce();
    } finally {
      complete.mockRestore();
      naturalWidth.mockRestore();
    }
  });

  it('generates responsive Unpic URLs for the private Worker image source', async () => {
    const ref = createRef<HTMLImageElement>();
    const { rerender } = render(
      <Image
        ref={ref}
        src={portraitUrl}
        alt="林若悠"
        width={1024}
        height={1536}
        quality={75}
        sizes="(max-width: 40rem) 50vw, 12rem"
        placeholder="blur"
        blurDataURL="data:image/webp;base64,UklGRg=="
      />,
    );

    const image = renderedImage('林若悠');
    expect(ref.current).toBe(image);
    expect(image).toHaveAttribute('width', '1024');
    expect(image).toHaveAttribute('height', '1536');
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(image).toHaveAttribute('decoding', 'async');
    expect(image).toHaveAttribute('sizes', '(max-width: 40rem) 50vw, 12rem');
    expect(image.style.backgroundImage).toContain('data:image/webp;base64,UklGRg==');

    const fallback = new URL(image.src);
    expect(fallback.pathname).toBe('/_next/image');
    expect(fallback.searchParams.get('w')).toBe('1080');

    const entries = srcsetEntries(image);
    expect(entries.length).toBeGreaterThan(1);
    expect(entries.map((entry) => entry.searchParams.get('w'))).toContain('640');
    for (const entry of entries) {
      expect(entry.pathname).toBe('/_next/image');
      expect(entry.searchParams.get('q')).toBe('75');
      expect(entry.searchParams.get('url')).toBe(
        '/_daoyuan/image/characters/images/v1/'
        + '%E6%9E%97%E8%8B%A5%E6%82%A0.image.0123456789.webp',
      );
    }

    fireEvent.load(image);
    await waitFor(() => {
      expect(image.style.backgroundImage).toBe('');
    });

    rerender(
      <Image
        src={alternatePortraitUrl}
        alt="林若悠"
        width={1024}
        height={1536}
        quality={75}
        sizes="(max-width: 40rem) 50vw, 12rem"
        placeholder="blur"
        blurDataURL="data:image/webp;base64,UklGRg=="
      />,
    );
    expect(image.style.backgroundImage).toContain('data:image/webp;base64,UklGRg==');
  });

  it('records settled decodes as reusable handoffs', async () => {
    const recordedPortraitUrl = portraitUrl.replace('0123456789', 'fedcba9876');
    render(
      <Image
        src={recordedPortraitUrl}
        alt="林若悠"
        width={1024}
        height={1536}
        quality={75}
      />,
    );
    const image = renderedImage('林若悠');
    expect(decodedImageHandoffFor(recordedPortraitUrl)).toBeUndefined();

    fireEvent.load(image);
    await waitFor(() => {
      expect(decodedImageHandoffFor(recordedPortraitUrl)).toBe(image.src);
    });
  });

  it('builds fixed thumbnail requests through the private Worker optimizer', () => {
    const request = getImageRequest({
      src: portraitUrl,
      width: 256,
      height: 384,
    });
    const fallback = new URL(request.src, window.location.href);
    const candidates = (request.srcSet ?? '')
      .split(',')
      .map((entry) => new URL(entry.trim().split(/\s+/u)[0]!, window.location.href));

    expect(fallback.pathname).toBe('/_next/image');
    expect(fallback.searchParams.get('w')).toBe('640');
    expect(fallback.searchParams.get('url')).toBe(
      '/_daoyuan/image/characters/images/v1/'
      + '%E6%9E%97%E8%8B%A5%E6%82%A0.image.0123456789.webp',
    );
    expect(candidates.map((candidate) => candidate.searchParams.get('w')))
      .toEqual(['256', '640']);
  });

  it('keeps the placeholder mounted until the loaded image finishes decoding', async () => {
    let finishDecode: (() => void) | undefined;
    const decode = vi.fn(() => new Promise<void>((resolve) => {
      finishDecode = resolve;
    }));
    const onLoad = vi.fn();

    render(
      <Image
        src={portraitUrl}
        alt="林若悠"
        width={1024}
        height={1536}
        placeholder="blur"
        blurDataURL="data:image/webp;base64,UklGRg=="
        onLoad={onLoad}
      />,
    );
    const image = renderedImage('林若悠');
    Object.defineProperty(image, 'decode', {
      configurable: true,
      value: decode,
    });

    fireEvent.load(image);

    expect(decode).toHaveBeenCalledOnce();
    expect(onLoad).not.toHaveBeenCalled();
    expect(image.style.backgroundImage).toContain('data:image/webp;base64,UklGRg==');

    await act(async () => {
      finishDecode?.();
    });

    expect(onLoad).toHaveBeenCalledOnce();
    expect(onLoad.mock.calls[0]?.[0].currentTarget).toBe(image);
    expect(image.style.backgroundImage).toBe('');
  });

  it('keeps original and legacy delivery direct and forwards the image ref', () => {
    const ref = createRef<HTMLImageElement>();
    const { rerender } = render(
      <Image
        ref={ref}
        src={portraitUrl}
        alt="林若悠"
        width={1024}
        height={1536}
        unoptimized
        loading="eager"
        fetchPriority="high"
      />,
    );

    const image = renderedImage('林若悠');
    expect(ref.current).toBe(image);
    expect(image).toHaveAttribute('src', portraitUrl);
    expect(image).not.toHaveAttribute('srcset');
    expect(image).toHaveAttribute('fetchpriority', 'high');

    rerender(
      <Image
        ref={ref}
        src="/legacy-portrait.webp"
        alt="林若悠"
        width={1024}
        height={1536}
      />,
    );
    expect(image).toHaveAttribute('src', '/legacy-portrait.webp');
    expect(image).not.toHaveAttribute('srcset');
  });

  it('preserves fill positioning when historical portraits lack dimensions', () => {
    render(
      <Image
        src={portraitUrl}
        alt="林若悠"
        fill
        quality={75}
        sizes="3.5rem"
      />,
    );

    const image = renderedImage('林若悠');
    expect(image).not.toHaveAttribute('width');
    expect(image).not.toHaveAttribute('height');
    expect(image).toHaveStyle({
      position: 'absolute',
      width: '100%',
      height: '100%',
      inset: '0',
    });
    expect(new URL(image.src).searchParams.get('w')).toBe('3840');
    expect(srcsetEntries(image).map((entry) => entry.searchParams.get('w'))).toContain('32');
  });
});
