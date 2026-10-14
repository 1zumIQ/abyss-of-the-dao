'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type MouseEvent,
  type TouchEvent,
} from 'react';

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@daoyuan/ui/dialog';

export interface LightboxImage {
  url: string;
  label: string;
  width?: number;
  height?: number;
}

export interface ImageLightboxProps {
  /**
 * Full-inventory image slots; null disables navigation to unloaded neighbors. The current index must be loaded,
 * and the caller fills missing pages promptly.
 */
  images: readonly (LightboxImage | null)[];
  /** Current image index; null closes the lightbox. */
  index: number | null;
  onClose(): void;
  onNavigate(index: number): void;
}

/** Navigation direction: 1 forward, -1 backward, 0 initial opening with scale/fade only. */
type LightboxDirection = -1 | 0 | 1;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function reducedMotionQuery(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return null;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY);
}

/**
 * Fullscreen transparent lightbox with centered bounded media and floating glass controls. Radix handles focus
 * trapping and Escape; add arrow keys, horizontal swipes, adjacent-image prefetch, and directional transitions.
 */
export function ImageLightbox({
  images,
  index,
  onClose,
  onNavigate,
}: ImageLightboxProps) {
  const t = useTranslations(registryMessages);
  const image = index === null ? undefined : images[index] ?? undefined;
  const canNavigate = (target: number) => (
    target >= 0 && target < images.length && images[target] !== null
  );
  const hasNavigation = images.reduce(
    (count, candidate) => (candidate === null ? count : count + 1),
    0,
  ) > 1;

  const [direction, setDirection] = useState<LightboxDirection>(0);
  const [leaving, setLeaving] = useState<LightboxImage | null>(null);
  const reducedMotionQueryRef = useRef<MediaQueryList | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const close = () => {
    setLeaving(null);
    onClose();
  };

  const navigate = (target: number) => {
    if (index === null || !canNavigate(target)) return;
    const prefersReducedMotion = (
      reducedMotionQueryRef.current ?? reducedMotionQuery()
    )?.matches === true;
    if (prefersReducedMotion) {
      setDirection(0);
      setLeaving(null);
    } else {
      setDirection(target > index ? 1 : -1);
      setLeaving(image ?? null);
    }
    onNavigate(target);
  };

  // Reduced-motion preference can change while open. Remove exiting media immediately
  // when reduction becomes active, since disabled animation will not fire animationend.
  useEffect(() => {
    const query = reducedMotionQuery();
    reducedMotionQueryRef.current = query;
    if (query === null) return undefined;

    const handleChange = (event: MediaQueryListEvent) => {
      if (event.matches) {
        setDirection(0);
        setLeaving(null);
      }
    };
    query.addEventListener('change', handleChange);
    return () => {
      query.removeEventListener('change', handleChange);
      reducedMotionQueryRef.current = null;
    };
  }, []);

  // Prefetch adjacent images so navigation transitions are not interrupted by loading.
  useEffect(() => {
    if (index === null) return;
    for (const slot of [index - 1, index + 1]) {
      const candidate = images[slot];
      if (candidate) {
        const preload = new Image();
        preload.src = candidate.url;
      }
    }
  }, [index, images]);

  const handleKeyDown = (event: KeyboardEvent) => {
    if (index === null) return;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
      event.preventDefault();
      navigate(event.key === 'ArrowRight' ? index + 1 : index - 1);
    }
  };

  // The content layer spans the viewport; clicking outside the media closes it.
  const handleBackdropClick = (event: MouseEvent) => {
    if (event.target === event.currentTarget) close();
  };

  const handleTouchStart = (event: TouchEvent) => {
    const touch = event.touches[0];
    touchStartRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (event: TouchEvent) => {
    const start = touchStartRef.current;
    touchStartRef.current = null;
    if (start === null || index === null) return;
    const touch = event.changedTouches[0];
    const deltaX = touch.clientX - start.x;
    const deltaY = touch.clientY - start.y;
    // Handle only clear horizontal swipes to avoid confusing taps or vertical scrolling.
    if (Math.abs(deltaX) < 48 || Math.abs(deltaX) < Math.abs(deltaY) * 1.5) {
      return;
    }
    navigate(deltaX < 0 ? index + 1 : index - 1);
  };

  return (
    <Dialog
      open={image !== undefined}
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      {image !== undefined && index !== null ? (
        <DialogContent
          className="c-pub-lightbox"
          overlayClassName="c-pub-lightbox__overlay"
          closeLabel={t("close_image_preview")}
          onClick={handleBackdropClick}
          onKeyDown={handleKeyDown}
          style={{ '--lightbox-direction': direction } as CSSProperties}
        >
          <div
            className="c-pub-lightbox__stage"
            onClick={handleBackdropClick}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            {leaving !== null && leaving.url !== image.url ? (
              /* Outgoing media overlays the incoming media for transition. */
              /* eslint-disable-next-line @next/next/no-img-element */
              <img
                key={`leaving-${leaving.url}`}
                className="c-pub-lightbox__image c-pub-lightbox__image--out"
                src={leaving.url}
                alt=""
                aria-hidden="true"
                draggable={false}
                onAnimationEnd={() => setLeaving(null)}
              />
            ) : null}
            {/* Published media uses immutable CDN URLs and needs no next/image optimization. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              key={image.url}
              className="c-pub-lightbox__image"
              src={image.url}
              alt={image.label}
              decoding="async"
              draggable={false}
            />
          </div>
          <div className="c-pub-lightbox__chrome">
            <div className="c-pub-lightbox__caption">
              <DialogTitle className="c-pub-lightbox__label">
                {image.label}
              </DialogTitle>
              <DialogDescription className="c-pub-lightbox__size">
                {image.width !== undefined && image.height !== undefined
                  ? `${image.width} × ${image.height}`
                  : t("preview_image")}
              </DialogDescription>
            </div>
            {hasNavigation ? (
              <div className="c-pub-lightbox__controls">
                <button
                  className="c-pub-lightbox__nav"
                  type="button"
                  aria-label={t("previous_image")}
                  disabled={!canNavigate(index - 1)}
                  onClick={() => navigate(index - 1)}
                >
                  <ChevronLeft aria-hidden="true" />
                </button>
                <span className="c-pub-lightbox__counter">
                  {index + 1} / {images.length}
                </span>
                <button
                  className="c-pub-lightbox__nav"
                  type="button"
                  aria-label={t("next_image")}
                  disabled={!canNavigate(index + 1)}
                  onClick={() => navigate(index + 1)}
                >
                  <ChevronRight aria-hidden="true" />
                </button>
              </div>
            ) : null}
          </div>
        </DialogContent>
      ) : null}
    </Dialog>
  );
}
