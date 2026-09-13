/** @vitest-environment jsdom */

import { createRef } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { Image, getImageRequest } from './image';

const source = 'https://assets.example/packages/cover.webp';
const blurDataURL = 'data:image/webp;base64,AAAA';

function pendingDecode() {
  let resolve!: () => void;
  const promise = new Promise<void>((onResolve) => {
    resolve = onResolve;
  });
  return { promise, resolve };
}

function cover() {
  return screen.getByRole<HTMLImageElement>('img', { name: '封面' });
}

afterEach(() => vi.restoreAllMocks());

describe('Workshop Cloudflare image readiness', () => {
  it('keeps direct asset delivery and reports load only after decoding', async () => {
    const decoded = pendingDecode();
    const onLoad = vi.fn();
    const ref = createRef<HTMLImageElement>();
    render(<Image ref={ref} src={source} alt="封面" fill onLoad={onLoad}
      placeholder="blur" blurDataURL={blurDataURL} />);
    const image = cover();
    Object.defineProperty(image, 'decode', { value: () => decoded.promise });

    expect(ref.current).toBe(image);
    expect(image.src).toBe(source);
    expect(getImageRequest({ src: source, width: 256, height: 384 }))
      .toEqual({ src: source });
    fireEvent.load(image);
    await act(async () => undefined);
    expect(onLoad).not.toHaveBeenCalled();
    expect(image.style.backgroundImage).toContain(blurDataURL);

    await act(async () => decoded.resolve());
    expect(onLoad).toHaveBeenCalledOnce();
    expect(onLoad.mock.calls[0]?.[0].currentTarget).toBe(image);
    expect(image.style.backgroundImage).not.toContain(blurDataURL);
  });

  it('waits for a cached image to decode even without a native load event', async () => {
    const decoded = pendingDecode();
    const onLoad = vi.fn();
    vi.spyOn(HTMLImageElement.prototype, 'complete', 'get').mockReturnValue(true);
    vi.spyOn(HTMLImageElement.prototype, 'naturalWidth', 'get').mockReturnValue(1024);
    const previousDecode = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'decode');
    Object.defineProperty(HTMLImageElement.prototype, 'decode', {
      configurable: true,
      value: () => decoded.promise,
    });

    try {
      render(<Image src={source} alt="封面" fill onLoad={onLoad}
        placeholder="blur" blurDataURL={blurDataURL} />);
      await act(async () => undefined);
      expect(onLoad).not.toHaveBeenCalled();

      await act(async () => decoded.resolve());
      expect(onLoad).toHaveBeenCalledOnce();
      fireEvent.load(cover());
      await act(async () => undefined);
      expect(onLoad).toHaveBeenCalledOnce();
    } finally {
      if (previousDecode) Object.defineProperty(HTMLImageElement.prototype, 'decode', previousDecode);
      else Reflect.deleteProperty(HTMLImageElement.prototype, 'decode');
    }
  });

  it('does not report readiness after a virtualized image unmounts', async () => {
    const decoded = pendingDecode();
    const onLoad = vi.fn();
    const view = render(<Image src={source} alt="封面" fill onLoad={onLoad} />);
    Object.defineProperty(cover(), 'decode', { value: () => decoded.promise });
    fireEvent.load(cover());
    view.unmount();

    await act(async () => decoded.resolve());
    expect(onLoad).not.toHaveBeenCalled();
  });
});
