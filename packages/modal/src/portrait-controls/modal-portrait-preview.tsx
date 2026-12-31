'use client';

import {
  type CSSProperties,
  type ReactNode,
  type Ref,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import type { ModalMediaControls, ModalMediaImage } from '@daoyuan/modal/media';

const MAX_VISIBLE_IMAGES = 5;

type ModalPortraitPreviewPresentation = 'strip' | 'stack';

export type ModalPortraitPreviewRenderRequest<Image extends ModalMediaImage> = {
  image: Image;
  className: string;
  loading: 'eager' | 'lazy';
  defer: boolean;
};

type ModalPortraitPreviewProps<Image extends ModalMediaImage> = Pick<ModalMediaControls<Image>, 'deferPreviews'> & {
  images: readonly Image[];
  previewIndex: number;
  previewRef?: Ref<HTMLDivElement>;
  visible: boolean;
  selectedIndex: number | null;
  renderImage(request: ModalPortraitPreviewRenderRequest<Image>): ReactNode;
  presentation?: ModalPortraitPreviewPresentation;
  vertical?: boolean;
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
  }
  viewport.toggleAttribute('data-overflow-before', axisOffset < -0.5);
  viewport.toggleAttribute('data-overflow-after', axisOffset + railSize > viewportSize + 0.5);
}

export function ModalPortraitPreview<Image extends ModalMediaImage>({
  images,
  previewIndex,
  deferPreviews,
  previewRef,
  visible,
  selectedIndex,
  renderImage,
  presentation = 'strip',
  vertical = false,
}: ModalPortraitPreviewProps<Image>) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  const activeItemRef = useRef<HTMLDivElement>(null);
  // Once a strip has started loading, later selections must not cancel its
  // images or replace them with placeholders.
  const [deferred, setDeferred] = useState(deferPreviews);
  if (deferred && !deferPreviews) setDeferred(false);

  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const rail = railRef.current;
    const activeItem = activeItemRef.current;
    if (!visible || !viewport || !rail || !activeItem || presentation !== 'strip') return;
    // CSS positions the vertical rail. Its edge masks can use the observer's
    // first measurement instead of forcing layout during the selection.
    if (!vertical || typeof ResizeObserver === 'undefined') {
      syncPreviewRail(viewport, rail, activeItem, vertical);
    }
    if (typeof ResizeObserver === 'undefined') return;

    const resizeObserver = new ResizeObserver(() => {
      syncPreviewRail(viewport, rail, activeItem, vertical);
      if (vertical) resizeObserver.disconnect();
    });
    resizeObserver.observe(viewport);
    resizeObserver.observe(rail);
    return () => resizeObserver.disconnect();
  }, [presentation, previewIndex, vertical, visible]);

  const minimumImageCount = presentation === 'stack' ? 1 : 2;
  if (
    images.length < minimumImageCount
    || previewIndex < 0
    || previewIndex >= images.length
  ) {
    return null;
  }

  const visibleImages = presentation === 'stack' ? images.slice(0, MAX_VISIBLE_IMAGES) : images;

  return (
    <div
      ref={previewRef}
      data-testid="modal-portrait-preview"
      className={[
        'c-modal-portrait-preview',
        visible ? 'is-visible' : undefined,
        vertical && presentation === 'strip'
          ? 'c-modal-portrait-preview--vertical'
          : undefined,
      ].filter(Boolean).join(' ')}
      style={vertical && presentation === 'strip' ? {
        '--modal-portrait-preview-active-index': previewIndex,
        '--modal-portrait-preview-item-count': visibleImages.length,
      } as CSSProperties : undefined}
      aria-hidden="true"
      data-presentation={presentation}
      data-count={visibleImages.length}
    >
      <div className="c-modal-portrait-preview__track">
        <div ref={viewportRef} className="c-modal-portrait-preview__viewport">
          <div ref={railRef} className="c-modal-portrait-preview__rail">
            {visibleImages.map((image, imageIndex) => {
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
                    // Decorative thumbnails must not compete with the main portrait.
                    loading: 'lazy',
                    defer: deferred && imageIndex !== previewIndex,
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
