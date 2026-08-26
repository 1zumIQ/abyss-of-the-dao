'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type ReactNode,
  type TouchEvent,
} from 'react';
import { createPortal } from 'react-dom';

import { useModalFrameOverlay } from '@daoyuan/catalog/modal/frame';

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
  onMouseDown?: (event: MouseEvent<HTMLElement>) => void;
  onMouseMove?: (event: MouseEvent<HTMLElement>) => void;
  onMouseUp?: (event: MouseEvent<HTMLElement>) => void;
  onTouchStart?: (event: TouchEvent<HTMLElement>) => void;
  onTouchMove?: (event: TouchEvent<HTMLElement>) => void;
  onTouchEnd?: (event: TouchEvent<HTMLElement>) => void;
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

type TouchStart = {
  x: number;
  y: number;
};

type PreviewDrag = {
  pointerX: number;
  pointerY: number;
  panX: number;
  panY: number;
};

const MAX_WARM_IMAGES = 3;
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
  previewCloseLabel = '关闭预览',
  warmImages,
}: ModalMediaProps<Image>) {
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
    outgoing?: Image;
    presentationReady: boolean;
    originalDeferred: boolean;
  }>(() => ({
    current: selectedImage,
    presentationReady: false,
    originalDeferred: false,
  }));
  if (transition.current?.url !== selectedImage?.url) {
    const outgoing = transition.outgoing ?? transition.current;
    const shouldTransition = Boolean(
      selectedImage && outgoing && !prefersReducedMotion(),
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
  const previewTouchStartRef = useRef<TouchStart | null>(null);
  const previewDragRef = useRef<PreviewDrag | null>(null);
  const previewCloseTimeoutRef = useRef<number | null>(null);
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
      const timeout = window.setTimeout(() => {
        release = warmImages(candidates);
      });
      return () => {
        window.clearTimeout(timeout);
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
    warmImages,
  ]);

  const closePreview = useCallback(() => {
    if (!previewOpenRef.current || previewCloseTimeoutRef.current !== null) return;
    setPreviewClosing(true);
    previewCloseTimeoutRef.current = window.setTimeout(() => {
      previewCloseTimeoutRef.current = null;
      previewOpenRef.current = false;
      setPreviewOpen(false);
      setPreviewClosing(false);
      setPreviewZoomed(false);
      setPreviewPan({ x: 0, y: 0 });
      setPreviewDragging(false);
      previewDragRef.current = null;
    }, PREVIEW_EXIT_MS);
  }, []);

  const openPreview = useCallback(() => {
    if (previewCloseTimeoutRef.current !== null) {
      window.clearTimeout(previewCloseTimeoutRef.current);
      previewCloseTimeoutRef.current = null;
    }
    previewOpenRef.current = true;
    setPreviewClosing(false);
    setPreviewOpen(true);
  }, []);

  useEffect(() => () => {
    if (previewCloseTimeoutRef.current !== null) {
      window.clearTimeout(previewCloseTimeoutRef.current);
    }
  }, []);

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
    const timeout = window.setTimeout(
      releaseOriginal,
      MEDIA_PRESENTATION_DEADLINE_MS,
    );
    return () => window.clearTimeout(timeout);
  }, [
    releaseOriginal,
    transition.originalDeferred,
    transition.outgoing,
    transition.presentationReady,
  ]);

  useEffect(() => {
    if (!transition.outgoing || !transition.presentationReady) return undefined;
    const timeout = window.setTimeout(clearOutgoing, MEDIA_TRANSITION_FALLBACK_MS);
    return () => window.clearTimeout(timeout);
  }, [clearOutgoing, transition.outgoing, transition.presentationReady]);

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

  const handlePreviewMouseDown = (event: MouseEvent<HTMLElement>) => {
    previewDragRef.current = {
      pointerX: event.clientX,
      pointerY: event.clientY,
      panX: previewPan.x,
      panY: previewPan.y,
    };
    if (previewZoomed) setPreviewDragging(true);
  };
  const handlePreviewMouseMove = (event: MouseEvent<HTMLElement>) => {
    const start = previewDragRef.current;
    if (!previewDragging || !start) return;
    setPreviewPan({
      x: start.panX + event.clientX - start.pointerX,
      y: start.panY + event.clientY - start.pointerY,
    });
  };
  const handlePreviewMouseUp = (event: MouseEvent<HTMLElement>) => {
    const start = previewDragRef.current;
    previewDragRef.current = null;
    setPreviewDragging(false);
    if (!start) return;
    const deltaX = event.clientX - start.pointerX;
    const deltaY = event.clientY - start.pointerY;
    if (Math.hypot(deltaX, deltaY) <= 6) {
      setPreviewZoomed((current) => {
        if (current) setPreviewPan({ x: 0, y: 0 });
        return !current;
      });
    }
  };
  const handlePreviewTouchStart = (event: TouchEvent<HTMLElement>) => {
    const touch = event.touches[0];
    if (!touch) return;
    previewTouchStartRef.current = { x: touch.clientX, y: touch.clientY };
    previewDragRef.current = {
      pointerX: touch.clientX,
      pointerY: touch.clientY,
      panX: previewPan.x,
      panY: previewPan.y,
    };
    if (previewZoomed) setPreviewDragging(true);
  };
  const handlePreviewTouchMove = (event: TouchEvent<HTMLElement>) => {
    const touch = event.touches[0];
    const start = previewDragRef.current;
    if (!previewDragging || !start || !touch) return;
    event.preventDefault();
    setPreviewPan({
      x: start.panX + touch.clientX - start.pointerX,
      y: start.panY + touch.clientY - start.pointerY,
    });
  };
  const handlePreviewTouchEnd = (event: TouchEvent<HTMLElement>) => {
    const start = previewTouchStartRef.current;
    const touch = event.changedTouches[0];
    previewTouchStartRef.current = null;
    previewDragRef.current = null;
    setPreviewDragging(false);
    if (!start || !touch) return;
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    if (Math.hypot(deltaX, deltaY) <= 6) {
      setPreviewZoomed((current) => {
        if (current) setPreviewPan({ x: 0, y: 0 });
        return !current;
      });
      return;
    }
    if (!previewZoomed) {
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
  const customControls = renderControls && activeGroup
    ? renderControls({
        groups: availableGroups,
        activeGroupId: activeGroup.id,
        activeIndex: selectedIndex,
        select,
        selectIndex,
        selectPrevious,
        selectNext,
      })
    : null;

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
        {transition.outgoing && !currentFailed ? (
          <span className="c-modal-media__outgoing" aria-hidden="true">
            {renderImage({
              image: transition.outgoing,
              alt: '',
              presentation: 'main',
              deferOriginal: false,
              className: joinClassNames('c-modal-media__image', imageClassName),
              draggable: false,
              onPresentationReady: () => undefined,
              onLoad: () => undefined,
              onError: clearOutgoing,
            })}
          </span>
        ) : null}
        {selectedImage && !currentFailed ? (
          <button
            ref={triggerRef}
            type="button"
            className={joinClassNames(
              'c-modal-media__preview-trigger',
              transition.outgoing ? 'is-transition-pending' : undefined,
              transition.presentationReady ? 'is-transitioning' : undefined,
            )}
            aria-label={`预览 ${selectedAlt} 大图`}
            onClick={openPreview}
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
              image: selectedImage,
              alt: selectedAlt,
              presentation: 'main',
              deferOriginal: transition.originalDeferred,
              className: joinClassNames('c-modal-media__image', imageClassName),
              draggable: false,
              onPresentationReady: () => markPresentationReady(selectedImage.url),
              onLoad: () => markPresented(selectedImage.url),
              onError: () => {
                clearOutgoing();
                markFailed(selectedImage.url);
              },
            })}
          </button>
        ) : (
          <div className="c-modal-media__fallback">{fallback}</div>
        )}
      </div>

      {customControls}
      {!renderControls && availableGroups.length > 1 ? (
        <div className="c-modal-media__groups" role="group" aria-label="图片分组">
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
            aria-label="上一张图片"
            disabled={!canSelectPrevious}
            onClick={selectPrevious}
          >
            <span aria-hidden="true">‹</span>
          </button>
          <div className="c-modal-media__items" role="group" aria-label="选择图片">
            {activeGroup.images.map((image, index) => (
              <button
                key={image.url}
                type="button"
                aria-label={`第 ${index + 1} 张图片`}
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
            aria-label="下一张图片"
            disabled={!canSelectNext}
            onClick={selectNext}
          >
            <span aria-hidden="true">›</span>
          </button>
        </div>
      ) : null}
      {action}

      {previewOpen && selectedImage && typeof document !== 'undefined'
        ? createPortal(
          <div
            ref={previewRef}
            className={joinClassNames(
              'c-modal-media__preview',
              previewClosing ? 'is-closing' : undefined,
            )}
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedAlt} 图片预览`}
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
              aria-label={previewCloseLabel}
              onClick={closePreview}
            >
              <CloseIcon />
            </button>
            <div
              className="c-modal-media__preview-stage"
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
                onMouseDown: handlePreviewMouseDown,
                onMouseMove: handlePreviewMouseMove,
                onMouseUp: handlePreviewMouseUp,
                onTouchStart: handlePreviewTouchStart,
                onTouchMove: handlePreviewTouchMove,
                onTouchEnd: handlePreviewTouchEnd,
              })}
            </div>
            <p className="c-modal-media__preview-tip">
              {previewZoomed ? '拖拽移动图片，轻触缩小' : '轻触图片放大，轻触背景关闭'}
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

function prefersReducedMotion(): boolean {
  return typeof window !== 'undefined'
    && (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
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
