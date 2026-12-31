// @vitest-environment jsdom

import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import { useState, type ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import {
  createImageAdapter,
  ImageAdapterProvider,
  useImageAdapter,
} from '@daoyuan/ui/image/client';

describe('image adapter context', () => {
  it('returns the adapter its App provided', () => {
    const adapter = createImageAdapter();
    const { result } = renderHook(() => useImageAdapter(), {
      wrapper: ({ children }: Readonly<{ children: ReactNode }>) => (
        <ImageAdapterProvider adapter={adapter}>{children}</ImageAdapterProvider>
      ),
    });

    expect(result.current).toBe(adapter);
  });

  it('renders unoptimized images outside a provider', () => {
    const { result } = renderHook(() => useImageAdapter());

    expect(result.current.getImageRequest({
      src: 'https://assets.example/a.webp',
      width: 320,
      height: 180,
    })).toEqual({ src: 'https://assets.example/a.webp' });
  });
});

/** What a browser shows for an image whose request has failed; assigning `src` requests it again, which fails too. */
function failImage(image: HTMLImageElement): void {
  const { src } = image;
  Object.defineProperties(image, {
    complete: { value: true },
    naturalWidth: { value: 0 },
    src: { get: () => src, set: () => { queueMicrotask(() => { image.dispatchEvent(new Event('error')); }); } },
  });
  image.dispatchEvent(new Event('error'));
}

describe('an image in server HTML', () => {
  it('reports a failure that came before hydration once', async () => {
    const { Image } = createImageAdapter();
    function Cover() {
      const [failures, setFailures] = useState(0);
      return (
        <>
          {/* An inline ref reattaches on every render. */}
          <Image alt="" fill onError={() => setFailures((count) => count + 1)} ref={() => undefined} src="https://assets.example/a.webp" />
          <output>{failures}</output>
        </>
      );
    }
    const container = document.createElement('div');
    container.innerHTML = renderToString(<Cover />);
    document.body.append(container);
    failImage(container.querySelector('img')!);

    render(<Cover />, { container, hydrate: true });

    await waitFor(() => expect(screen.getByRole('status')).not.toHaveTextContent('0'));
    await act(async () => undefined);
    expect(screen.getByRole('status')).toHaveTextContent('1');
  });
});
