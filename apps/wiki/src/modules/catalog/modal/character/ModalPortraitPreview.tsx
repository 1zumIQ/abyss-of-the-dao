'use client';

import { type AnimationEvent, type CSSProperties, useLayoutEffect, useRef } from 'react';
import type { PortraitAsset } from '@daoyuan/catalog/character/domain';
import { recordDecodedImageHandoff } from '@daoyuan/ui/image/handoff';

import {
  getImageRequest,
  Image,
  progressiveImageThumbnailDimensions,
} from '@/platform/image/client';

const MAX_VISIBLE_PORTRAITS = 5;
const TARGET_OFFSET = Math.floor(MAX_VISIBLE_PORTRAITS / 2);

export type ModalPortraitPreviewPresentation = 'strip' | 'stack';

export interface ModalPortraitPreviewProps {
  portraits: readonly PortraitAsset[];
  previewIndex: number | null;
  selectedIndex: number | null;
  /** Allows a variant target with only one portrait to opt into the preview. */
  allowSingle?: boolean;
  presentation?: ModalPortraitPreviewPresentation;
  vertical?: boolean;
  state?: 'visible' | 'exiting';
  onExitComplete?: () => void;
}

function syncPreviewRail(
  viewport: HTMLDivElement,
  rail: HTMLDivElement,
  vertical: boolean,
) {
  const activeItem = viewport.querySelector<HTMLElement>(
    '.c-modal-portrait-preview__item[data-active="true"]',
  );
  if (!activeItem) return;

  const viewportStyle = getComputedStyle(viewport);
  const viewportWidth = viewport.clientWidth
    - Number.parseFloat(viewportStyle.paddingLeft)
    - Number.parseFloat(viewportStyle.paddingRight);
  const viewportHeight = viewport.clientHeight
    - Number.parseFloat(viewportStyle.paddingTop)
    - Number.parseFloat(viewportStyle.paddingBottom);
  const centeredLeft = (viewportWidth - activeItem.offsetWidth) / 2
    - activeItem.offsetLeft;
  const centeredTop = (viewportHeight - activeItem.offsetHeight) / 2
    - activeItem.offsetTop;
  const left = Math.min(0, Math.max(viewportWidth - rail.scrollWidth, centeredLeft));
  const top = Math.min(0, Math.max(viewportHeight - rail.scrollHeight, centeredTop));
  const axisOffset = vertical ? top : left;
  const viewportSize = vertical ? viewportHeight : viewportWidth;
  const railSize = vertical ? rail.scrollHeight : rail.scrollWidth;

  rail.style.setProperty('--modal-portrait-preview-offset-x', `${vertical ? 0 : left}px`);
  rail.style.setProperty('--modal-portrait-preview-offset-y', `${vertical ? top : 0}px`);
  viewport.toggleAttribute('data-overflow-before', axisOffset < -0.5);
  viewport.toggleAttribute('data-overflow-after', axisOffset + railSize > viewportSize + 0.5);
}

export function ModalPortraitPreview({
  portraits,
  previewIndex,
  selectedIndex,
  allowSingle = false,
  presentation = 'strip',
  vertical = false,
  state = 'visible',
  onExitComplete,
}: ModalPortraitPreviewProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const railRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const viewport = viewportRef.current;
    const rail = railRef.current;
    if (!viewport || !rail || presentation !== 'strip') return;

    const sync = () => syncPreviewRail(viewport, rail, vertical);
    sync();

    // Vertical geometry follows the media size declaratively. One initial
    // measurement keeps its edge fades accurate without a read/write loop on
    // every animated media frame.
    if (vertical) return;

    if (typeof ResizeObserver === 'undefined') return;
    const resizeObserver = new ResizeObserver(sync);
    resizeObserver.observe(viewport);
    resizeObserver.observe(rail);
    return () => resizeObserver.disconnect();
  }, [presentation, previewIndex, vertical]);

  const minimumPortraitCount = allowSingle ? 1 : 2;
  if (
    previewIndex === null
    || portraits.length < minimumPortraitCount
    || !Number.isInteger(previewIndex)
    || previewIndex < 0
    || previewIndex >= portraits.length
  ) {
    return null;
  }

  const visibleCount = presentation === 'stack'
    ? Math.min(MAX_VISIBLE_PORTRAITS, portraits.length)
    : portraits.length;
  const maximumStart = portraits.length - visibleCount;
  const startIndex = presentation === 'stack'
    ? Math.min(Math.max(previewIndex - TARGET_OFFSET, 0), maximumStart)
    : 0;
  const visiblePortraits = portraits.slice(startIndex, startIndex + visibleCount);

  return (
    <div
      className={[
        'c-modal-portrait-preview',
        vertical && presentation === 'strip'
          ? 'c-modal-portrait-preview--vertical'
          : undefined,
      ].filter(Boolean).join(' ')}
      style={vertical && presentation === 'strip' ? {
        '--modal-portrait-preview-active-index': previewIndex - startIndex,
        '--modal-portrait-preview-item-count': visiblePortraits.length,
      } as CSSProperties : undefined}
      aria-hidden="true"
      data-presentation={presentation}
      data-count={visiblePortraits.length}
      data-state={state}
      onAnimationEnd={(event: AnimationEvent<HTMLDivElement>) => {
        if (
          state === 'exiting'
          && event.target === event.currentTarget
        ) {
          onExitComplete?.();
        }
      }}
    >
      <div className="c-modal-portrait-preview__track">
        <div ref={viewportRef} className="c-modal-portrait-preview__viewport">
          <div ref={railRef} className="c-modal-portrait-preview__rail">
            {visiblePortraits.map((portrait, offset) => {
              const portraitIndex = startIndex + offset;
              const dimensions = progressiveImageThumbnailDimensions(portrait);
              if (!dimensions) return null;

              const resourceUrl = getImageRequest({
                src: portrait.url,
                ...dimensions,
              }).src;
              const distance = Math.abs(portraitIndex - previewIndex);

              return (
                <div
                  key={portrait.url}
                  className="c-modal-portrait-preview__item"
                  // Vertical rail cards overlap, so paint order falls off with
                  // distance from the active card; otherwise a later card would
                  // cover a nearer one when the active card is raised.
                  style={vertical && presentation === 'strip' ? {
                    zIndex: visiblePortraits.length + 1 - distance,
                  } : undefined}
                  data-active={portraitIndex === previewIndex ? 'true' : undefined}
                  data-selected={portraitIndex === selectedIndex ? 'true' : undefined}
                  data-distance={Math.min(distance, 2)}
                >
                  <Image
                    {...dimensions}
                    src={resourceUrl}
                    alt=""
                    className="c-modal-portrait-preview__image"
                    placeholder="blur"
                    blurDataURL={portrait.blurDataURL}
                    unoptimized
                    loading={distance <= TARGET_OFFSET ? 'eager' : 'lazy'}
                    decoding="async"
                    onLoad={(event) => {
                      recordDecodedImageHandoff(
                        portrait.url,
                        event.currentTarget.currentSrc || resourceUrl,
                      );
                    }}
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
