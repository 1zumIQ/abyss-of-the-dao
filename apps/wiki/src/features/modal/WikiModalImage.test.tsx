import { fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  decodedImageHandoffFor,
  recordDecodedImageHandoff,
} from '@daoyuan/ui/image/handoff';

import {
  prefetchWikiModalImageThumbnails,
  resolveWikiModalPreviewImage,
  WikiModalPortraitPreviewImage,
} from "./WikiModalImage";
import { TestImageAdapterProvider, testImageAdapter } from '@/shared/testing/catalog-image-adapter';

const image = {
  url: 'https://assets.example/characters/images/v1/wiki-modal.image.0123456789.webp',
  width: 1_024,
  height: 1_536,
  blurDataURL: 'data:image/webp;base64,UklGRg==',
  og: {
    url: 'https://assets.example/characters/images/v1/wiki-modal-og.image.0123456789.webp',
    width: 1_200,
    height: 630,
  },
};

const { getImageRequest } = testImageAdapter;

const createdImages: FakeImage[] = [];
const prefetchCleanups: Array<() => void> = [];

class FakeImage {
  decoding = '';
  fetchPriority = '';
  src = '';
  currentSrc = '';
  onload: ((event: Event) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;

  constructor() {
    createdImages.push(this);
  }
}

describe('Wiki modal image renderer', () => {
  afterEach(() => {
    for (const cleanup of prefetchCleanups.splice(0)) cleanup();
    createdImages.length = 0;
    vi.unstubAllGlobals();
  });

  it('records the provider thumbnail as a decoded handoff for the source image', async () => {
    const preview = resolveWikiModalPreviewImage(image, getImageRequest);
    if (!preview) throw new Error('Expected a managed preview image');

    const { container } = render(
      <TestImageAdapterProvider>
        <WikiModalPortraitPreviewImage
          request={{
            image,
            className: '',
            loading: 'eager',
            defer: false,
          }}
        />
      </TestImageAdapterProvider>,
    );
    const renderedImage = container.querySelector('img');
    if (!renderedImage) throw new Error('Expected a preview image element');

    fireEvent.load(renderedImage);

    await waitFor(() => {
      expect(decodedImageHandoffFor(image.url)).toBe(preview.resourceUrl);
    });
  });

  it('warms the exact provider thumbnail and records it for handoff', async () => {
    vi.stubGlobal('Image', FakeImage);
    const source = {
      ...image,
      url: image.url.replace('0123456789', '123456789a'),
    };
    const preview = resolveWikiModalPreviewImage(source, getImageRequest);
    if (!preview) throw new Error('Expected a managed preview image');

    prefetchCleanups.push(prefetchWikiModalImageThumbnails([source], getImageRequest)!);

    expect(createdImages).toHaveLength(1);
    expect(createdImages[0]?.src).toBe(preview.resourceUrl);
    createdImages[0]!.currentSrc = preview.resourceUrl;
    createdImages[0]!.onload?.(new Event('load'));
    await waitFor(() => expect(decodedImageHandoffFor(source.url)).toBe(preview.resourceUrl));

    prefetchCleanups.push(prefetchWikiModalImageThumbnails([source], getImageRequest)!);
    expect(createdImages).toHaveLength(1);
  });

  it('defers cold preview requests without treating the placeholder as a decoded thumbnail', async () => {
    const source = { ...image, url: image.url.replace('0123456789', 'ba98765432') };
    const preview = resolveWikiModalPreviewImage(source, getImageRequest)!;
    const renderPreview = (defer: boolean) => (
      <TestImageAdapterProvider>
        <WikiModalPortraitPreviewImage
          request={{ image: source, className: '', loading: 'lazy', defer }}
        />
      </TestImageAdapterProvider>
    );
    const { getByAltText, queryByAltText, rerender } = render(renderPreview(true));
    expect(queryByAltText('')).not.toBeInTheDocument();
    expect(decodedImageHandoffFor(source.url)).toBeUndefined();

    rerender(renderPreview(false));
    expect(getByAltText('')).toHaveAttribute('src', preview.resourceUrl);
    fireEvent.load(getByAltText(''));
    await waitFor(() => expect(decodedImageHandoffFor(source.url)).toBe(preview.resourceUrl));

    rerender(renderPreview(true));
    expect(getByAltText('')).toHaveAttribute('src', preview.resourceUrl);
  });

  it('deduplicates an in-flight thumbnail warmup', () => {
    vi.stubGlobal('Image', FakeImage);
    const source = {
      ...image,
      url: image.url.replace('0123456789', 'abcdef0123'),
    };

    prefetchCleanups.push(prefetchWikiModalImageThumbnails([source], getImageRequest)!);
    prefetchCleanups.push(prefetchWikiModalImageThumbnails([source], getImageRequest)!);

    expect(createdImages).toHaveLength(1);
  });

  it('does not confuse a different decoded size with the preview resource', () => {
    vi.stubGlobal('Image', FakeImage);
    const source = {
      ...image,
      url: image.url.replace('0123456789', '0a1b2c3d4e'),
    };
    const preview = resolveWikiModalPreviewImage(source, getImageRequest);
    if (!preview) throw new Error('Expected a managed preview image');
    recordDecodedImageHandoff(source.url, `${preview.resourceUrl}&other-size=true`);

    prefetchCleanups.push(prefetchWikiModalImageThumbnails([source], getImageRequest)!);

    expect(createdImages).toHaveLength(1);
    expect(createdImages[0]?.src).toBe(preview.resourceUrl);
  });
});
