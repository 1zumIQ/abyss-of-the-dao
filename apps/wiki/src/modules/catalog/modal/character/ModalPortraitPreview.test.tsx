import { act, fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { PortraitAsset } from '@daoyuan/catalog/character/domain';
import { decodedImageHandoffFor } from '@daoyuan/ui/image/handoff';

import {
  getImageRequest,
  progressiveImageThumbnailDimensions,
} from '@/platform/image/client';
import { ModalPortraitPreview } from './ModalPortraitPreview';

const blurDataURL = 'data:image/webp;base64,UklGRg==';

function portrait(index: number): PortraitAsset {
  const hash = index.toString(16).padStart(10, '0');
  const url = `https://assets.example/characters/images/v1/portrait-${index}.image.${hash}.webp`;
  return {
    url,
    width: 900,
    height: 1_200,
    blurDataURL,
    og: {
      url: `${url}.jpg`,
      width: 450,
      height: 600,
    },
  };
}

const portraits = Array.from({ length: 7 }, (_, index) => portrait(index));

function renderedItems(container: HTMLElement) {
  return [...container.querySelectorAll<HTMLElement>('.c-modal-portrait-preview__item')];
}

function renderedIndices(container: HTMLElement) {
  return renderedItems(container).map((item) => {
    const image = item.querySelector<HTMLImageElement>('img');
    const match = image?.src.match(/portrait-(\d+)\.image/u);
    return Number(match?.[1]);
  });
}

describe('ModalPortraitPreview', () => {
  it('renders no decorative preview without a target or a multi-portrait group', () => {
    const { container, rerender } = render(
      <ModalPortraitPreview
        portraits={portraits}
        previewIndex={null}
        selectedIndex={0}
      />,
    );
    expect(container).toBeEmptyDOMElement();

    rerender(
      <ModalPortraitPreview
        portraits={[portraits[0]!]}
        previewIndex={0}
        selectedIndex={0}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('renders an explicitly allowed single portrait without a selected marker', () => {
    const { container } = render(
      <ModalPortraitPreview
        portraits={[portraits[0]!]}
        previewIndex={0}
        selectedIndex={null}
        allowSingle
      />,
    );

    expect(renderedIndices(container)).toEqual([0]);
    expect(container.querySelector('.c-modal-portrait-preview__item[data-active="true"]'))
      .toBeInTheDocument();
    expect(container.querySelector('.c-modal-portrait-preview__item[data-selected="true"]'))
      .not.toBeInTheDocument();
  });

  it.each([
    { previewIndex: 0, vertical: false },
    { previewIndex: 3, vertical: true },
    { previewIndex: 6, vertical: false },
  ])('renders the full sliding strip around index $previewIndex', ({ previewIndex, vertical }) => {
    const { container } = render(
      <ModalPortraitPreview
        portraits={portraits}
        previewIndex={previewIndex}
        selectedIndex={2}
        vertical={vertical}
      />,
    );

    const preview = container.querySelector('.c-modal-portrait-preview');
    const activeItem = container.querySelector<HTMLElement>(
      '.c-modal-portrait-preview__item[data-active="true"]',
    );
    const selectedItem = container.querySelector('.c-modal-portrait-preview__item[data-selected="true"]');
    expect(preview).toHaveAttribute('aria-hidden', 'true');
    expect(preview).toHaveAttribute('data-presentation', 'strip');
    if (vertical) {
      expect(preview).toHaveClass('c-modal-portrait-preview--vertical');
      const activeLayer = Number(activeItem?.style.zIndex);
      const surroundingLayers = renderedItems(container)
        .filter((item) => item !== activeItem)
        .map((item) => Number(item.style.zIndex));
      expect(activeLayer).toBeGreaterThan(Math.max(...surroundingLayers));
    } else {
      expect(preview).not.toHaveClass('c-modal-portrait-preview--vertical');
    }
    expect(renderedIndices(container)).toEqual([0, 1, 2, 3, 4, 5, 6]);

    expect(activeItem?.querySelector('img')?.src).toContain(`portrait-${previewIndex}.image`);
    expect(selectedItem?.querySelector('img')?.src).toContain('portrait-2.image');
    expect(renderedItems(container).map((item) => item.dataset.distance))
      .toEqual(portraits.map((_, index) => String(Math.min(Math.abs(index - previewIndex), 2))));
  });

  it('keeps only the visible five-item window in stack presentation', () => {
    const { container } = render(
      <ModalPortraitPreview
        portraits={portraits}
        previewIndex={5}
        selectedIndex={4}
        presentation="stack"
      />,
    );

    const preview = container.querySelector('.c-modal-portrait-preview');
    const items = renderedItems(container);
    expect(preview).toHaveAttribute('data-presentation', 'stack');
    expect(items).toHaveLength(5);
    expect(renderedIndices(container)).toEqual([2, 3, 4, 5, 6]);
    expect(items.find((item) => item.dataset.active === 'true')?.querySelector('img')?.src)
      .toContain('portrait-5.image');
    expect(items.find((item) => item.dataset.selected === 'true')?.querySelector('img')?.src)
      .toContain('portrait-4.image');
  });

  it('completes exit only when the root animation finishes', () => {
    const onExitComplete = vi.fn();
    const { container } = render(
      <ModalPortraitPreview
        portraits={portraits}
        previewIndex={2}
        selectedIndex={0}
        state="exiting"
        onExitComplete={onExitComplete}
      />,
    );
    const preview = container.querySelector('.c-modal-portrait-preview')!;
    const item = container.querySelector('.c-modal-portrait-preview__item')!;

    // React selects the WebKit-prefixed animation event in jsdom's style environment.
    fireEvent(item, new Event('webkitAnimationEnd', { bubbles: true }));
    expect(onExitComplete).not.toHaveBeenCalled();

    fireEvent(preview, new Event('webkitAnimationEnd', { bubbles: true }));
    expect(onExitComplete).toHaveBeenCalledOnce();
  });

  it('renders deterministic blur thumbnails and records the decoded resource handoff', async () => {
    const source = portraits[3]!;
    const dimensions = progressiveImageThumbnailDimensions(source)!;
    const resourceUrl = getImageRequest({ src: source.url, ...dimensions }).src;
    const { container } = render(
      <ModalPortraitPreview
        portraits={portraits.slice(2, 5)}
        previewIndex={1}
        selectedIndex={0}
      />,
    );
    const activeImage = container.querySelector<HTMLImageElement>(
      '.c-modal-portrait-preview__item[data-active="true"] img',
    );

    expect(activeImage).not.toBeNull();
    expect(activeImage).toHaveAttribute('src', resourceUrl);
    expect(activeImage).not.toHaveAttribute('srcset');
    expect(activeImage).not.toHaveAttribute('src', source.url);
    expect(activeImage?.style.backgroundImage).toContain(blurDataURL);
    expect(decodedImageHandoffFor(source.url)).toBeUndefined();

    let finishDecode: (() => void) | undefined;
    Object.defineProperty(activeImage, 'decode', {
      configurable: true,
      value: () => new Promise<void>((resolve) => {
        finishDecode = resolve;
      }),
    });
    fireEvent.load(activeImage!);
    expect(decodedImageHandoffFor(source.url)).toBeUndefined();

    await act(async () => {
      finishDecode?.();
    });
    expect(decodedImageHandoffFor(source.url)).toBe(resourceUrl);
  });
});
