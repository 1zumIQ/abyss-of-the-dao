'use client';

import { useTimerSlot } from '@daoyuan/effect-kit/react';
import { useTranslations } from '@daoyuan/i18n/react';
import { modalMessages } from '@daoyuan/modal/messages';
import { getModalImageAspect } from '@daoyuan/modal/layout';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type TouchEvent,
} from 'react';
import { createPortal } from 'react-dom';

import { useModalFrameOverlay } from '@daoyuan/modal/frame/overlay';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';

export type ModalMediaImage = {
  url: string;
  label?: string;
  width?: number;
  height?: number;
};

export type ModalMediaGroup<Image extends ModalMediaImage = ModalMediaImage> = {
  id: string;
  label: string;
  images: readonly Image[];
};

export type ModalMediaRenderRequest<Image extends ModalMediaImage> = {
  image: Image;
  alt: string;
  presentation: 'main' | 'preview';
  /** Keep a warmed backing visible until the current visual transition settles. */
  deferOriginal: boolean;
  className: string;
  style?: CSSProperties;
  draggable: false;
  /** The renderer has decoded pixels that can be presented for this image. */
  onPresentationReady(): void;
  /** The renderer's full-quality resource has loaded. */
  onLoad(): void;
  onError(): void;
};

export type ModalMediaSelection<Image extends ModalMediaImage> = {
  groupId: string;
  index: number;
  image: Image;
};

export type ModalMediaControls<Image extends ModalMediaImage> = {
  groups: readonly ModalMediaGroup<Image>[];
  activeGroupId: string;
  activeIndex: number;
  deferPreviews: boolean;
  select(groupId: string, index: number): void;
  selectIndex(index: number): void;
  selectPrevious(): void;
  selectNext(): void;
};

export type ModalMediaProps<Image extends ModalMediaImage> = {
  label: string;
  groups: readonly ModalMediaGroup<Image>[];
  renderImage(request: ModalMediaRenderRequest<Image>): ReactNode;
  fallback: ReactNode;
  /** Already displayed by the opener. Never changes the selected image. */
  openingImageUrl?: string;
  activeGroupId?: string;
  activeIndex?: number;
  defaultGroupId?: string;
  defaultIndex?: number;
  onSelectionChange?(selection: ModalMediaSelection<Image>): void;
  onActiveImageChange?(image: Image): void;
  action?: ReactNode;
  className?: string;
  imageClassName?: string;
  renderControls?(controls: ModalMediaControls<Image>): ReactNode;
  previewCloseSignal?: string | number;
  previewCloseLabel?: string;
  warmImages?(images: readonly Image[]): void | (() => void);
};

type MediaLayer<Image extends ModalMediaImage> = Pick<ModalMediaRenderRequest<Image>, 'image' | 'deferOriginal'>;

type TouchStart = {
  x: number;
  y: number;
};

type PreviewDrag = {
  pointerId: number;
  pointerX: number;
  pointerY: number;
  panX: number;
  panY: number;
};

const MAX_WARM_IMAGES = 3;
/** How long a closing preview stays mounted; the preview's style carries it to its exit animation. */
const PREVIEW_EXIT_MS = 220;
const MEDIA_PRESENTATION_DEADLINE_MS = 1_000;
const MEDIA_TRANSITION_FALLBACK_MS = 1_000;
const claimedModalMediaTouchEvents = new WeakSet<Event>();

export function isModalMediaTouchGestureClaimed(event: Event): boolean {
  return claimedModalMediaTouchEvents.has(event);
}

export function ModalMedia<Image extends ModalMediaImage>({
  label,
  groups,
  renderImage,
  fallback,
  openingImageUrl,
  activeGroupId,
  activeIndex,
  defaultGroupId,
  defaultIndex = 0,
  onSelectionChange,
  onActiveImageChange,
  action,
  className,
  imageClassName,
  renderControls,
  previewCloseSignal,
  previewCloseLabel,
  warmImages,
}: ModalMediaProps<Image>) {
  const t = useTranslations(modalMessages);
  const availableGroups = useMemo(
    () => groups.filter((group) => group.images.length > 0),
    [groups],
  );
  const firstGroup = availableGroups[0];
  const [internalSelection, setInternalSelection] = useState(() => ({
    groupId: defaultGroupId ?? firstGroup?.id ?? '',
    index: defaultIndex,
  }));
  const requestedGroupId = activeGroupId ?? internalSelection.groupId;
  const activeGroup = availableGroups.find((group) => group.id === requestedGroupId)
    ?? firstGroup;
  const requestedIndex = activeIndex ?? internalSelection.index;
  const selectedIndex = activeGroup
    ? Math.min(Math.max(requestedIndex, 0), activeGroup.images.length - 1)
    : 0;
  const selectedImage = activeGroup?.images[selectedIndex];
  const [failedUrls, setFailedUrls] = useState<ReadonlySet<string>>(() => new Set());
  const [presentedUrls, setPresentedUrls] = useState<ReadonlySet<string>>(() => new Set());
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewClosing, setPreviewClosing] = useState(false);
  const [previewZoomed, setPreviewZoomed] = useState(false);
  const [previewPan, setPreviewPan] = useState({ x: 0, y: 0 });
  const [previewDragging, setPreviewDragging] = useState(false);
  const [transition, setTransition] = useState<{
    current?: Image;
    outgoing?: MediaLayer<Image>;
    presentationReady: boolean;
    originalDeferred: boolean;
  }>(() => {
    // Only carry artwork that is still available in this view.
    let outgoing: MediaLayer<Image> | undefined;
    if (selectedImage && openingImageUrl && openingImageUrl !== selectedImage.url) {
      for (const group of availableGroups) {
        const image = group.images.find(({ url }) => url === openingImageUrl);
        if (image) {
          outgoing = { image, deferOriginal: true };
          break;
        }
      }
    }
    return { current: selectedImage, outgoing, presentationReady: false, originalDeferred: false };
  });
  if (transition.current?.url !== selectedImage?.url) {
    // An interrupted reveal already has pixels. Keep that layer, including
    // its loading policy, until the next selection has pixels of its own.
    const outgoing = transition.outgoing && !transition.presentationReady
      ? transition.outgoing
      : transition.current && { image: transition.current, deferOriginal: transition.originalDeferred };
    const shouldTransition = Boolean(
      selectedImage
      && outgoing
      && selectedImage.url !== outgoing.image.url
      && !failedUrls.has(outgoing.image.url)
      && !prefersReducedMotion(),
    );
    setTransition({
      current: selectedImage,
      outgoing: shouldTransition ? outgoing : undefined,
      presentationReady: false,
      originalDeferred: Boolean(
        shouldTransition
        && selectedImage
        && !presentedUrls.has(selectedImage.url),
      ),
    });
  }
  const triggerRef = useRef<HTMLButtonElement>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const previewCloseRef = useRef<HTMLButtonElement>(null);
  const previewOpenRef = useRef(false);
  const touchStartRef = useRef<TouchStart | null>(null);
  const touchGestureClaimedRef = useRef(false);
  const previewDragRef = useRef<PreviewDrag | null>(null);
  const previewClose = useTimerSlot();
  const warmDelay = useTimerSlot();
  const presentationDeadline = useTimerSlot();
  const transitionFallback = useTimerSlot();
  const wasPreviewOpenRef = useRef(false);

  const select = useCallback((groupId: string, index: number) => {
    const group = availableGroups.find((candidate) => candidate.id === groupId);
    const image = group?.images[index];
    if (!group || !image) return;
    if (activeGroupId === undefined || activeIndex === undefined) {
      setInternalSelection({ groupId, index });
    }
    onSelectionChange?.({ groupId, index, image });
  }, [activeGroupId, activeIndex, availableGroups, onSelectionChange]);

  const selectIndex = useCallback((index: number) => {
    if (!activeGroup) return;
    select(activeGroup.id, index);
  }, [activeGroup, select]);

  const canSelectPrevious = Boolean(activeGroup && selectedIndex > 0);
  const canSelectNext = Boolean(
    activeGroup && selectedIndex < activeGroup.images.length - 1,
  );
  const selectPrevious = useCallback(() => {
    if (canSelectPrevious) selectIndex(selectedIndex - 1);
  }, [canSelectPrevious, selectIndex, selectedIndex]);
  const selectNext = useCallback(() => {
    if (canSelectNext) selectIndex(selectedIndex + 1);
  }, [canSelectNext, selectIndex, selectedIndex]);

  useEffect(() => {
    if (selectedImage) onActiveImageChange?.(selectedImage);
  }, [onActiveImageChange, selectedImage]);

  useEffect(() => {
    if (
      !activeGroup
      || !selectedImage
      || transition.outgoing
      || typeof window === 'undefined'
    ) return undefined;
    const candidates = [
      selectedImage,
      activeGroup.images[selectedIndex - 1],
      activeGroup.images[selectedIndex + 1],
      ...availableGroups
        .filter((group) => group.id !== activeGroup.id)
        .map((group) => group.images[0]),
    ].filter((image): image is Image => Boolean(image))
      .filter((image, index, items) => (
        items.findIndex((candidate) => candidate.url === image.url) === index
      ))
      .slice(0, MAX_WARM_IMAGES);

    if (warmImages) {
      let release: void | (() => void);
      warmDelay.arm(0, () => {
        release = warmImages(candidates);
      });
      return () => {
        warmDelay.clear();
        release?.();
      };
    }

    const warmers = candidates
      .filter((image) => image.url !== selectedImage.url)
      .map((image) => {
        const warmer = new window.Image();
        warmer.decoding = 'async';
        warmer.src = image.url;
        return warmer;
      });
    return () => {
      for (const warmer of warmers) {
        warmer.onload = null;
        warmer.onerror = null;
      }
    };
  }, [
    activeGroup,
    availableGroups,
    selectedImage,
    selectedIndex,
    transition.outgoing,
    warmDelay,
    warmImages,
  ]);

  const closePreview = useCallback(() => {
    if (!previewOpenRef.current || previewClose.armed) return;
    setPreviewClosing(true);
    previewClose.arm(PREVIEW_EXIT_MS, () => {
      previewOpenRef.current = false;
      setPreviewOpen(false);
      setPreviewClosing(false);
      setPreviewZoomed(false);
      setPreviewPan({ x: 0, y: 0 });
      setPreviewDragging(false);
      previewDragRef.current = null;
    });
  }, [previewClose]);

  const openPreview = useCallback(() => {
    previewClose.clear();
    previewOpenRef.current = true;
    setPreviewClosing(false);
    setPreviewOpen(true);
  }, [previewClose]);

  useEffect(() => {
    closePreview();
  }, [closePreview, previewCloseSignal]);

  const previewOverlay = useMemo(() => (
    previewOpen
      ? {
          getElement: () => previewRef.current,
          onEscape: closePreview,
        }
      : null
  ), [closePreview, previewOpen]);
  useModalFrameOverlay(previewOverlay);

  useEffect(() => {
    if (previewOpen) {
      previewCloseRef.current?.focus({ preventScroll: true });
    } else if (wasPreviewOpenRef.current) {
      triggerRef.current?.focus({ preventScroll: true });
    }
    wasPreviewOpenRef.current = previewOpen;
  }, [previewOpen]);

  const markFailed = useCallback((url: string) => {
    setFailedUrls((current) => {
      if (current.has(url)) return current;
      return new Set([...current, url]);
    });
  }, []);

  const markPresented = useCallback((url: string) => {
    setPresentedUrls((current) => (
      current.has(url) ? current : new Set([...current, url])
    ));
  }, []);

  const markPresentationReady = useCallback((url: string) => {
    setTransition((current) => (
      current.current?.url === url && current.outgoing && !current.presentationReady
        ? { ...current, presentationReady: true }
        : current
    ));
  }, []);

  const clearOutgoing = useCallback(() => {
    setTransition((current) => (
      current.outgoing
        ? {
            current: current.current,
            presentationReady: false,
            originalDeferred: false,
          }
        : current
    ));
  }, []);

  const releaseOriginal = useCallback(() => {
    setTransition((current) => (
      current.outgoing && current.originalDeferred && !current.presentationReady
        ? { ...current, originalDeferred: false }
        : current
    ));
  }, []);

  useEffect(() => {
    if (
      !transition.outgoing
      || transition.presentationReady
      || !transition.originalDeferred
    ) return undefined;
    presentationDeadline.arm(MEDIA_PRESENTATION_DEADLINE_MS, releaseOriginal);
    return () => { presentationDeadline.clear(); };
  }, [
    presentationDeadline,
    releaseOriginal,
    transition.originalDeferred,
    transition.outgoing,
    transition.presentationReady,
  ]);

  useEffect(() => {
    if (!transition.outgoing || !transition.presentationReady) return undefined;
    if (prefersReducedMotion()) {
      clearOutgoing();
      return undefined;
    }
    transitionFallback.arm(MEDIA_TRANSITION_FALLBACK_MS, clearOutgoing);
    return () => { transitionFallback.clear(); };
  }, [clearOutgoing, transition.outgoing, transition.presentationReady, transitionFallback]);

  const handleNavigationKey = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === 'ArrowLeft' && canSelectPrevious) {
      event.preventDefault();
      selectPrevious();
    } else if (event.key === 'ArrowRight' && canSelectNext) {
      event.preventDefault();
      selectNext();
    }
  };

  const handleTouchStartCapture = (event: TouchEvent<HTMLElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
    touchGestureClaimedRef.current = false;
  };
  const handleTouchMoveCapture = (event: TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    const touch = event.touches[0];
    if (!start || !touch) return;
    if (!touchGestureClaimedRef.current) {
      const direction = resolveSwipeDirection(
        touch.clientX - start.x,
        touch.clientY - start.y,
        event.currentTarget.clientWidth,
      );
      touchGestureClaimedRef.current = (
        (direction === 'previous' && canSelectPrevious)
        || (direction === 'next' && canSelectNext)
      );
    }
    if (touchGestureClaimedRef.current) {
      claimedModalMediaTouchEvents.add(event.nativeEvent);
    }
  };
  const handleTouchEndCapture = (event: TouchEvent<HTMLElement>) => {
    if (touchGestureClaimedRef.current) {
      claimedModalMediaTouchEvents.add(event.nativeEvent);
    }
  };
  const handleTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const start = touchStartRef.current;
    const touch = event.changedTouches[0];
    touchStartRef.current = null;
    touchGestureClaimedRef.current = false;
    if (!start || !touch) return;
    navigateFromSwipe(
      touch.clientX - start.x,
      touch.clientY - start.y,
      event.currentTarget.clientWidth,
      selectPrevious,
      selectNext,
    );
  };

  const handlePreviewPointerDown = (event: PointerEvent<HTMLElement>) => {
    if (event.target === event.currentTarget || !event.isPrimary || event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    previewDragRef.current = {
      pointerId: event.pointerId,
      pointerX: event.clientX,
      pointerY: event.clientY,
      panX: previewPan.x,
      panY: previewPan.y,
    };
    if (previewZoomed) setPreviewDragging(true);
  };
  const handlePreviewPointerMove = (event: PointerEvent<HTMLElement>) => {
    const start = previewDragRef.current;
    if (!previewDragging || !start || start.pointerId !== event.pointerId) return;
    setPreviewPan({
      x: start.panX + event.clientX - start.pointerX,
      y: start.panY + event.clientY - start.pointerY,
    });
  };
  const handlePreviewPointerCancel = (event: PointerEvent<HTMLElement>) => {
    if (previewDragRef.current?.pointerId !== event.pointerId) return;
    previewDragRef.current = null;
    setPreviewDragging(false);
  };
  const handlePreviewPointerUp = (event: PointerEvent<HTMLElement>) => {
    const start = previewDragRef.current;
    if (!start || start.pointerId !== event.pointerId) return;
    previewDragRef.current = null;
    setPreviewDragging(false);
    const deltaX = event.clientX - start.pointerX;
    const deltaY = event.clientY - start.pointerY;
    if (Math.hypot(deltaX, deltaY) <= 6) {
      setPreviewZoomed((current) => {
        if (current) setPreviewPan({ x: 0, y: 0 });
        return !current;
      });
    } else if (!previewZoomed && event.pointerType === 'touch') {
      navigateFromSwipe(
        deltaX,
        deltaY,
        event.currentTarget.clientWidth,
        selectPrevious,
        selectNext,
      );
    }
  };

  const multipleImages = Boolean(activeGroup && activeGroup.images.length > 1);
  const currentFailed = Boolean(selectedImage && failedUrls.has(selectedImage.url));
  const selectedAlt = selectedImage?.label || label;
  const previewImageAspect = getModalImageAspect(selectedImage);
  const customControls = renderControls && activeGroup
    ? renderControls({
        groups: availableGroups,
        activeGroupId: activeGroup.id,
        activeIndex: selectedIndex,
        deferPreviews: transition.originalDeferred,
        select,
        selectIndex,
        selectPrevious,
        selectNext,
      })
    : null;

  // Keep the painted image mounted as it moves behind the incoming one.
  const renderLayer = ({ image, deferOriginal }: MediaLayer<Image>, outgoing = false) => (
    <span
      key={image.url}
      aria-hidden={outgoing || undefined}
      className={joinClassNames(
        'c-modal-media__layer',
        !outgoing && transition.outgoing ? 'is-transition-pending' : undefined,
        !outgoing && transition.presentationReady ? 'is-transitioning' : undefined,
      )}
      onAnimationEnd={(event) => {
        if (
          event.target === event.currentTarget
          && event.animationName === 'modal-media-reveal'
        ) {
          clearOutgoing();
        }
      }}
    >
      {renderImage({
        image,
        alt: outgoing ? '' : selectedAlt,
        presentation: 'main',
        deferOriginal,
        className: joinClassNames('c-modal-media__image', imageClassName),
        draggable: false,
        onPresentationReady: () => markPresentationReady(image.url),
        onLoad: () => markPresented(image.url),
        onError: () => {
          clearOutgoing();
          if (!outgoing) markFailed(image.url);
        },
      })}
    </span>
  );

  return (
    <div className={joinClassNames('c-modal-media', className)}>
      <div
        className="c-modal-media__stage"
        onKeyDown={handleNavigationKey}
        onTouchStartCapture={handleTouchStartCapture}
        onTouchMoveCapture={handleTouchMoveCapture}
        onTouchEndCapture={handleTouchEndCapture}
        onTouchEnd={handleTouchEnd}
      >
        {selectedImage && !currentFailed ? (
          <button
            ref={triggerRef}
            type="button"
            className="c-modal-media__preview-trigger"
            aria-label={t('previewLarge', { name: selectedAlt })}
            onClick={openPreview}
          >
            {transition.outgoing && renderLayer(transition.outgoing, true)}
            {renderLayer({ image: selectedImage, deferOriginal: transition.originalDeferred })}
          </button>
        ) : (
          <div className="c-modal-media__fallback">{fallback}</div>
        )}
      </div>

      {customControls || action ? (
        <div className="c-modal-media__controls">
          {customControls}
          {action ? <div className="c-modal-media__action">{action}</div> : null}
        </div>
      ) : null}
      {!renderControls && availableGroups.length > 1 ? (
        <div className="c-modal-media__groups" role="group" aria-label={t('imageGroups')}>
          {availableGroups.map((group) => (
            <button
              key={group.id}
              type="button"
              aria-pressed={group.id === activeGroup?.id}
              onClick={() => select(group.id, 0)}
            >
              {group.label}
            </button>
          ))}
        </div>
      ) : null}

      {!renderControls && multipleImages && activeGroup ? (
        <div className="c-modal-media__navigation">
          <button
            type="button"
            aria-label={t('previousImage')}
            disabled={!canSelectPrevious}
            onClick={selectPrevious}
          >
            <span aria-hidden="true">‹</span>
          </button>
          <div className="c-modal-media__items" role="group" aria-label={t('chooseImage')}>
            {activeGroup.images.map((image, index) => (
              <button
                key={image.url}
                type="button"
                aria-label={t('imageNumber', { index: index + 1 })}
                aria-pressed={index === selectedIndex}
                onClick={() => selectIndex(index)}
              />
            ))}
          </div>
          <span className="c-modal-media__counter" role="status" aria-live="polite">
            {selectedIndex + 1} / {activeGroup.images.length}
          </span>
          <button
            type="button"
            aria-label={t('nextImage')}
            disabled={!canSelectNext}
            onClick={selectNext}
          >
            <span aria-hidden="true">›</span>
          </button>
        </div>
      ) : null}

      {previewOpen && selectedImage && typeof document !== 'undefined'
        ? createPortal(
          <div
            ref={previewRef}
            className={joinClassNames(
              'c-modal-media__preview',
              previewClosing ? 'is-closing' : undefined,
            )}
            style={{ '--modal-media-preview-exit': `${PREVIEW_EXIT_MS}ms` } as CSSProperties}
            role="dialog"
            aria-modal="true"
            aria-label={t('imagePreview', { name: selectedAlt })}
            onKeyDown={handleNavigationKey}
            onMouseDown={(event) => {
              event.stopPropagation();
              if (event.target === event.currentTarget) closePreview();
            }}
          >
            <button
              ref={previewCloseRef}
              type="button"
              className="c-modal-media__preview-close"
              aria-label={previewCloseLabel ?? t('closePreview')}
              onClick={closePreview}
            >
              <CloseIcon />
            </button>
            <div
              className="c-modal-media__preview-stage"
              style={previewImageAspect ? {
                '--modal-preview-image-aspect': previewImageAspect,
              } as CSSProperties : undefined}
              // Own gestures above the renderer's backing/original layers so
              // visible pixels remain interactive while the original loads.
              onPointerDown={handlePreviewPointerDown}
              onPointerMove={handlePreviewPointerMove}
              onPointerUp={handlePreviewPointerUp}
              onPointerCancel={handlePreviewPointerCancel}
              onLostPointerCapture={handlePreviewPointerCancel}
              onMouseDown={(event) => {
                event.stopPropagation();
                if (event.target === event.currentTarget) closePreview();
              }}
            >
              {failedUrls.has(selectedImage.url) ? fallback : renderImage({
                image: selectedImage,
                alt: selectedAlt,
                presentation: 'preview',
                deferOriginal: false,
                className: joinClassNames(
                  'c-modal-media__preview-image',
                  previewZoomed ? 'is-zoomed' : undefined,
                  previewDragging ? 'is-dragging' : undefined,
                ),
                style: {
                  transform: previewZoomed
                    ? `translate(${previewPan.x}px, ${previewPan.y}px) scale(2)`
                    : undefined,
                },
                draggable: false,
                onPresentationReady: () => undefined,
                onLoad: () => undefined,
                onError: () => markFailed(selectedImage.url),
              })}
            </div>
            <p className="c-modal-media__preview-tip">
              {previewZoomed ? t('zoomedHint') : t('previewHint')}
            </p>
          </div>,
          document.body,
        )
        : null}
    </div>
  );
}

function navigateFromSwipe(
  deltaX: number,
  deltaY: number,
  width: number,
  selectPrevious: () => void,
  selectNext: () => void,
): void {
  const direction = resolveSwipeDirection(deltaX, deltaY, width);
  if (direction === 'previous') selectPrevious();
  else if (direction === 'next') selectNext();
}

function resolveSwipeDirection(
  deltaX: number,
  deltaY: number,
  width: number,
): 'previous' | 'next' | null {
  const threshold = Math.max(24, width * 0.08);
  if (Math.abs(deltaX) < threshold || Math.abs(deltaX) <= Math.abs(deltaY) * 1.2) {
    return null;
  }
  return deltaX > 0 ? 'previous' : 'next';
}

function joinClassNames(...values: Array<string | undefined>): string {
  return values.filter(Boolean).join(' ');
}

function CloseIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" focusable="false">
      <path d="M6 6l12 12M18 6L6 18" fill="none" stroke="currentColor" strokeLinecap="round" strokeWidth="2" />
    </svg>
  );
}
