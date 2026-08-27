'use client';

import {
  useCallback,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';

import { ModalFrame } from '@daoyuan/catalog/modal/frame';
import {
  ModalMedia,
  type ModalMediaGroup,
  type ModalMediaImage,
  type ModalMediaRenderRequest,
} from '@daoyuan/catalog/modal/media';

import { useModalEntryCollapse } from './use-modal-entry-collapse';

export type ModalEntryMedia<Image extends ModalMediaImage = ModalMediaImage> = {
  label: string;
  groups: readonly ModalMediaGroup<Image>[];
  renderImage(request: ModalMediaRenderRequest<Image>): ReactNode;
  fallback: ReactNode;
};

export type ModalEntryLayoutProps<Image extends ModalMediaImage = ModalMediaImage> = {
  ariaLabel: string;
  onRequestClose(): void;
  /** App-owned identity block: badge/title and, when available, an info grid. */
  summary: ReactNode;
  /** App-owned markdown body. */
  children: ReactNode;
  /** When present, the entry renders as media + content split with the mobile cover choreography. */
  media?: ModalEntryMedia<Image>;
  controls?: ReactNode;
  beforeContent?: ReactNode;
  closeLabel?: string;
  closeIcon?: ReactNode;
  controlsClassName?: string;
  closeButtonClassName?: string;
  dialogClassName?: string;
  contentClassName?: string;
  summaryClassName?: string;
};

function getImageAspect(image: ModalMediaImage | undefined): number | null {
  if (
    image?.width === undefined
    || image.height === undefined
    || !Number.isFinite(image.width)
    || !Number.isFinite(image.height)
    || image.width <= 0
    || image.height <= 0
  ) {
    return null;
  }
  return image.width / image.height;
}

function getInitialImageAspect<Image extends ModalMediaImage>(
  media: ModalEntryMedia<Image> | undefined,
): number | null {
  const initialGroup = media?.groups.find((group) => group.images.length > 0);
  return getImageAspect(initialGroup?.images[0]);
}

function formatAspect(aspect: number): string {
  return aspect.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

function joinClassNames(...values: Array<string | false | undefined>): string {
  return values.filter(Boolean).join(' ');
}

/**
 * Shared entry modal composition: optional cover media beside/above an
 * app-owned summary + markdown body. Without media it degrades to a
 * single-column reading layout.
 */
export function ModalEntryLayout<Image extends ModalMediaImage = ModalMediaImage>({
  ariaLabel,
  onRequestClose,
  summary,
  children,
  media,
  controls,
  beforeContent,
  closeLabel,
  closeIcon,
  controlsClassName,
  closeButtonClassName,
  dialogClassName,
  contentClassName,
  summaryClassName,
}: ModalEntryLayoutProps<Image>) {
  const [imageAspect, setImageAspect] = useState<number | null>(() => (
    getInitialImageAspect(media)
  ));
  const handleActiveImageChange = useCallback((image: Image) => {
    setImageAspect(getImageAspect(image));
  }, []);

  const {
    dialogRef,
    contentRef,
    summaryRef,
    isMobileViewport,
    isCollapsed,
    collapse,
    handleContentScroll,
  } = useModalEntryCollapse({ enabled: Boolean(media) });
  const isBodyHidden = Boolean(media) && isMobileViewport && !isCollapsed;

  const dialogStyle: CSSProperties | undefined = (
    media && imageAspect !== null
      ? { '--modal-entry-image-aspect': formatAspect(imageAspect) } as CSSProperties
      : undefined
  );

  return (
    <ModalFrame
      ariaLabel={ariaLabel}
      onRequestClose={onRequestClose}
      controls={controls}
      beforeContent={beforeContent}
      closeLabel={closeLabel}
      closeIcon={closeIcon}
      controlsClassName={controlsClassName}
      closeButtonClassName={closeButtonClassName}
      dialogClassName={joinClassNames(
        'c-modal-entry',
        media && 'c-modal-entry--media',
        isCollapsed && 'is-collapsed',
        dialogClassName,
      )}
      dialogStyle={dialogStyle}
      dialogRef={dialogRef}
    >
      {media ? (
        <ModalMedia
          className="c-modal-entry__media"
          label={media.label}
          groups={media.groups}
          renderImage={media.renderImage}
          fallback={media.fallback}
          onActiveImageChange={handleActiveImageChange}
        />
      ) : null}
      <div
        ref={contentRef}
        className={joinClassNames('c-modal-entry__content', contentClassName)}
        onScroll={handleContentScroll}
      >
        <div
          ref={summaryRef}
          className={joinClassNames('c-modal-entry__summary', summaryClassName)}
        >
          {summary}
        </div>
        {media && isMobileViewport && !isCollapsed ? (
          <button
            type="button"
            className="c-modal-entry__scroll-cue"
            aria-label="阅读正文"
            onClick={collapse}
          >
            <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
              <path
                d="M6 9l6 6 6-6"
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
              />
            </svg>
          </button>
        ) : null}
        <div
          className="c-modal-entry__body"
          inert={isBodyHidden || undefined}
          aria-hidden={isBodyHidden || undefined}
        >
          {children}
        </div>
      </div>
    </ModalFrame>
  );
}
