'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { modalMessages } from '@daoyuan/catalog/modal/messages';

import {
  useCallback,
  useId,
  useState,
  type ReactNode,
} from 'react';

import { getModalImageAspect, getModalMediaStyle } from '@daoyuan/catalog/modal/layout';
import { ModalFrame } from '@daoyuan/catalog/modal/frame';
import {
  ModalMedia,
  type ModalMediaControls,
  type ModalMediaGroup,
  type ModalMediaImage,
  type ModalMediaRenderRequest,
} from '@daoyuan/catalog/modal/media';
import { useModalVerticalCover } from '@daoyuan/catalog/modal/vertical-cover';

export type ModalEntryMedia<Image extends ModalMediaImage = ModalMediaImage> = {
  label: string;
  /** Desktop composition; mobile always uses the shared vertical cover. */
  placement?: 'side' | 'top';
  groups: readonly ModalMediaGroup<Image>[];
  renderImage(request: ModalMediaRenderRequest<Image>): ReactNode;
  renderControls?(
    controls: ModalMediaControls<Image>,
    context: { isMobileViewport: boolean },
  ): ReactNode;
  warmImages?(images: readonly Image[]): void | (() => void);
  fallback: ReactNode;
};

export type ModalEntryLayoutProps<Image extends ModalMediaImage = ModalMediaImage> = {
  ariaLabel: string;
  /** Stable entry identity used to reset the mobile cover between entries. */
  resetKey: string;
  onRequestClose(): void;
  /** App-owned identity block: badge/title and, when available, an info grid. */
  summary: ReactNode | ((actions: ModalEntrySummaryActions) => ReactNode);
  /** App-owned markdown body. */
  children: ReactNode;
  /** When present, the entry renders as media + content split with the mobile cover choreography. */
  media?: ModalEntryMedia<Image>;
  /** Let the app summary own the mobile reveal action instead of rendering the shared scroll cue. */
  mobileRevealInSummary?: boolean;
  /**
   * Frame chrome actions rendered beside close. The function form receives the
   * shared viewport so persistent entry links can join the frame controls row
   * on desktop while the summary header keeps them on mobile.
   */
  controls?: ReactNode | ((context: { isMobileViewport: boolean }) => ReactNode);
  beforeContent?: ReactNode;
  closeLabel?: string;
  closeIcon?: ReactNode;
  controlsClassName?: string;
  closeButtonClassName?: string;
  dialogClassName?: string;
  contentClassName?: string;
  summaryClassName?: string;
};

export type ModalEntrySummaryActions = {
  canRevealContent: boolean;
  revealContent(): void;
  isMobileViewport: boolean;
};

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
  resetKey,
  onRequestClose,
  summary,
  children,
  media,
  mobileRevealInSummary = false,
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
  const t = useTranslations(modalMessages);
  const scrollCueId = useId();
  const isPortrait = Boolean(media && media.placement !== 'top');
  const [activeImage, setActiveImage] = useState(() => (
    media?.groups.find((group) => group.images.length > 0)?.images[0]
  ));

  const {
    dialogRef,
    contentRef,
    summaryRef,
    bodyRef,
    cueRef,
    phase,
    isMobileViewport,
    isCoverViewport,
    isCollapsed,
    isCollapsing,
    isExpanding,
    isBodyHidden,
    collapse,
    requestLayoutSync,
  } = useModalVerticalCover({
    enabled: Boolean(media),
    desktopEnabled: media?.placement === 'top',
    resetKey,
  });
  const handleActiveImageChange = useCallback((image: Image) => {
    setActiveImage(image);
    requestLayoutSync();
  }, [requestLayoutSync]);

  const dialogStyle = media && (isPortrait || getModalImageAspect(activeImage) !== undefined)
    ? getModalMediaStyle(activeImage)
    : undefined;
  const scrollCue = media
    && isMobileViewport
    && !mobileRevealInSummary
    && !isCollapsed
    && !isCollapsing ? (
    <button
      id={scrollCueId}
      ref={cueRef}
      type="button"
      className="c-modal-entry__scroll-cue c-modal-cover__scroll-cue"
      aria-label={t('readBody')}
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
  ) : null;
  const summaryContent = typeof summary === 'function'
    ? summary({
        canRevealContent: isCoverViewport && phase === 'expanded',
        revealContent: collapse,
        isMobileViewport,
      })
    : summary;
  const controlsContent = typeof controls === 'function'
    ? controls({ isMobileViewport })
    : controls;

  return (
    <ModalFrame
      ariaLabel={ariaLabel}
      onRequestClose={onRequestClose}
      controls={controlsContent}
      beforeContent={beforeContent}
      closeLabel={closeLabel}
      closeIcon={closeIcon}
      controlsClassName={controlsClassName}
      closeButtonClassName={closeButtonClassName}
      outsideDialog={scrollCue}
      dialogAriaOwns={scrollCue ? scrollCueId : undefined}
      dialogClassName={joinClassNames(
        'c-modal-entry',
        'c-modal-cover',
        media && 'c-modal-entry--media',
        isPortrait && 'c-modal-portrait',
        media?.placement === 'top' && 'c-modal-entry--media-top',
        isCoverViewport && 'c-modal-entry--cover-active',
        isCollapsed && 'is-collapsed',
        isCollapsing && 'is-collapsing',
        isExpanding && 'is-expanding',
        dialogClassName,
      )}
      dialogStyle={dialogStyle}
      dialogRef={dialogRef}
    >
      {media ? (
        <ModalMedia
          className={joinClassNames(
            'c-modal-entry__media c-modal-cover__media',
            isPortrait && 'c-modal-portrait__media',
          )}
          label={media.label}
          groups={media.groups}
          renderImage={media.renderImage}
          renderControls={media.renderControls
            ? (mediaControls) => media.renderControls?.(
                mediaControls,
                { isMobileViewport },
              )
            : undefined}
          warmImages={media.warmImages}
          fallback={media.fallback}
          onActiveImageChange={handleActiveImageChange}
        />
      ) : null}
      <div
        ref={contentRef}
        className={joinClassNames(
          'c-modal-entry__content c-modal-cover__content',
          isPortrait && 'c-modal-portrait__content',
          contentClassName,
        )}
      >
        <div
          ref={summaryRef}
          className={joinClassNames(
            'c-modal-entry__summary c-modal-cover__summary',
            isPortrait && 'c-modal-portrait__summary',
            summaryClassName,
          )}
        >
          {summaryContent}
        </div>
        <div
          ref={bodyRef}
          className={joinClassNames(
            'c-modal-entry__body c-modal-cover__body',
            isPortrait && 'c-modal-portrait__body',
          )}
          inert={isBodyHidden || undefined}
          aria-hidden={isBodyHidden || undefined}
        >
          {children}
        </div>
      </div>
    </ModalFrame>
  );
}
