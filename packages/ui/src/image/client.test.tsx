// @vitest-environment jsdom

import { renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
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
