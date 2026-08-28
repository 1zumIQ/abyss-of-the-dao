'use client';

import {
  type AnimationEvent,
  type CSSProperties,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';

import type { ModalMediaImage } from '@daoyuan/catalog/modal/media';

const MAX_VISIBLE_IMAGES = 5;
const TARGET_OFFSET = Math.floor(MAX_VISIBLE_IMAGES / 2);
const EXIT_ANIMATION_FALLBACK_MS = 400;

export type ModalPortraitPreviewPresentation = 'strip' | 'stack';

export type ModalPortraitPreviewRenderRequest<Image extends ModalMediaImage> = {
  image: Image;
  className: string;
  loading: 'eager' | 'lazy';
};

type ModalPortraitPreviewProps<Image extends ModalMediaImage> = {
  images: readonly Image[];
  previewIndex: number | null;
  selectedIndex: number | null;
  renderImage(request: ModalPortraitPreviewRenderRequest<Image>): ReactNode;
  /** Allows a variant target with only one image to opt into the preview. */
  allowSingle?: boolean;
  presentation?: ModalPortraitPreviewPresentation;
  vertical?: boolean;
  state?: 'visible' | 'exiting';
  onExitComplete?(): void;
};

function syncPreviewRail(
  viewport: HTMLDivElement,
  rail: HTMLDivElement,
  activeItem: HTMLElement,
  vertical: boolean,
) {
  const viewportStyle = getComputedStyle(viewport);
  const viewportSize = vertical
    ? viewport.clientHeight
      - Number.parseFloat(viewportStyle.paddingTop)
      - Number.parseFloat(viewportStyle.paddingBottom)
    : viewport.clientWidth
      - Number.parseFloat(viewportStyle.paddingLeft)
      - Number.parseFloat(viewportStyle.paddingRight);
  const activeSize = vertical ? activeItem.offsetHeight : activeItem.offsetWidth;
  const activeOffset = vertical ? activeItem.offsetTop : activeItem.offsetLeft;
  const railSize = vertical ? rail.scrollHeight : rail.scrollWidth;
  const centeredOffset = (viewportSize - activeSize) / 2 - activeOffset;
  const axisOffset = Math.min(0, Math.max(viewportSize - railSize, centeredOffset));

  if (!vertical) {
    rail.style.setProperty('--modal-portrait-preview-offset-x', `${axisOffset}px`);
    rail.style.setProperty('--modal-portrait-preview-offset-y', '0px');
  }
  viewport.toggleAttribute('data-overflow-before', axisOffset < -0.5);
  viewport.toggleAttribute('data-overflow-after', axisOffset + railSize > viewportSize + 0.5);
}

export function ModalPortraitPreview<Image extends ModalMediaImage>({
  images,
  previewIndex,
  selectedIndex,
  renderImage,
  allowSingle = false,
  presentation = 'strip',
  vertical = false,
  state = 'visible',
  onExitComplete,
}: ModalPortraitPreviewProps<Image>) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const activeItemRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const rail = railRef.current;
    const activeItem = activeItemRef.current;
    if (!viewport || !rail || !activeItem || vertical || presentation !== 'strip') return;
    syncPreviewRail(viewport, rail, activeItem, false);
  }, [presentation, previewIndex, vertical]);

  useEffect(() => {
    const viewport = viewportRef.current;
    const rail = railRef.current;
    const activeItem = activeItemRef.current;
    if (!viewport || !rail || !activeItem || presentation !== 'strip') return;

    if (typeof ResizeObserver === 'undefined') {
      if (vertical) syncPreviewRail(viewport, rail, activeItem, true);
      return;
    }

    const resizeObserver = new ResizeObserver(() => {
      const currentActiveItem = activeItemRef.current;
      if (!currentActiveItem) return;
      syncPreviewRail(viewport, rail, currentActiveItem, vertical);
      if (vertical) resizeObserver.disconnect();
    });
    resizeObserver.observe(viewport);
    resizeObserver.observe(rail);
    return () => resizeObserver.disconnect();
  }, [presentation, previewIndex, vertical]);

  useEffect(() => {
    if (state !== 'exiting' || !onExitComplete) return;
    const timeout = window.setTimeout(onExitComplete, EXIT_ANIMATION_FALLBACK_MS);
    return () => window.clearTimeout(timeout);
  }, [onExitComplete, state]);

  const minimumImageCount = allowSingle ? 1 : 2;
  if (
    previewIndex === null
    || images.length < minimumImageCount
    || !Number.isInteger(previewIndex)
    || previewIndex < 0
    || previewIndex >= images.length
  ) {
    return null;
  }

  const visibleCount = presentation === 'stack'
    ? Math.min(MAX_VISIBLE_IMAGES, images.length)
    : images.length;
  const maximumStart = images.length - visibleCount;
  const startIndex = presentation === 'stack'
    ? Math.min(Math.max(previewIndex - TARGET_OFFSET, 0), maximumStart)
    : 0;
  const visibleImages = images.slice(startIndex, startIndex + visibleCount);

  return (
    <div
      data-testid="modal-portrait-preview"
      className={[
        'c-modal-portrait-preview',
        vertical && presentation === 'strip'
          ? 'c-modal-portrait-preview--vertical'
          : undefined,
      ].filter(Boolean).join(' ')}
      style={vertical && presentation === 'strip' ? {
        '--modal-portrait-preview-active-index': previewIndex - startIndex,
        '--modal-portrait-preview-item-count': visibleImages.length,
      } as CSSProperties : undefined}
      aria-hidden="true"
      data-presentation={presentation}
      data-count={visibleImages.length}
      data-state={state}
      onAnimationEnd={(event: AnimationEvent<HTMLDivElement>) => {
        if (state === 'exiting' && event.target === event.currentTarget) {
          onExitComplete?.();
        }
      }}
    >
      <div className="c-modal-portrait-preview__track">
        <div ref={viewportRef} className="c-modal-portrait-preview__viewport">
          <div ref={railRef} className="c-modal-portrait-preview__rail">
            {visibleImages.map((image, offset) => {
              const imageIndex = startIndex + offset;
              const distance = Math.abs(imageIndex - previewIndex);

              return (
                <div
                  key={image.url}
                  ref={imageIndex === previewIndex ? activeItemRef : undefined}
                  className="c-modal-portrait-preview__item"
                  style={vertical && presentation === 'strip' ? {
                    zIndex: visibleImages.length + 1 - distance,
                  } : undefined}
                  data-active={imageIndex === previewIndex ? 'true' : undefined}
                  data-selected={imageIndex === selectedIndex ? 'true' : undefined}
                  data-distance={Math.min(distance, 2)}
                >
                  {renderImage({
                    image,
                    className: 'c-modal-portrait-preview__image',
                    loading: distance <= TARGET_OFFSET ? 'eager' : 'lazy',
                  })}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
