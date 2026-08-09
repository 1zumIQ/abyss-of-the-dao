'use client';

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
}

export function ModalPortraitPreview({
  portraits,
  previewIndex,
  selectedIndex,
  allowSingle = false,
  presentation = 'strip',
  vertical = false,
}: ModalPortraitPreviewProps) {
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

  const visibleCount = Math.min(MAX_VISIBLE_PORTRAITS, portraits.length);
  const maximumStart = portraits.length - visibleCount;
  const startIndex = Math.min(
    Math.max(previewIndex - TARGET_OFFSET, 0),
    maximumStart,
  );
  const visiblePortraits = portraits.slice(startIndex, startIndex + visibleCount);

  return (
    <div
      className={[
        'c-modal-portrait-preview',
        vertical && presentation === 'strip'
          ? 'c-modal-portrait-preview--vertical'
          : undefined,
      ].filter(Boolean).join(' ')}
      aria-hidden="true"
      data-presentation={presentation}
      data-count={visiblePortraits.length}
    >
      <div className="c-modal-portrait-preview__track">
        {visiblePortraits.map((portrait, offset) => {
          const portraitIndex = startIndex + offset;
          const dimensions = progressiveImageThumbnailDimensions(portrait);
          if (!dimensions) return null;

          const resourceUrl = getImageRequest({
            src: portrait.url,
            ...dimensions,
          }).src;

          return (
            <div
              key={portrait.url}
              className="c-modal-portrait-preview__item"
              data-active={portraitIndex === previewIndex ? 'true' : undefined}
              data-selected={portraitIndex === selectedIndex ? 'true' : undefined}
              data-distance={Math.min(Math.abs(portraitIndex - previewIndex), 2)}
            >
              <Image
                {...dimensions}
                src={resourceUrl}
                alt=""
                className="c-modal-portrait-preview__image"
                placeholder="blur"
                blurDataURL={portrait.blurDataURL}
                unoptimized
                loading="eager"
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
  );
}
