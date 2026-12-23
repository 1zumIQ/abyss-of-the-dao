'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { uiMessages } from '@daoyuan/ui/messages';
import { cn } from '@daoyuan/ui/cn';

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
  /** Names the dialog and shows beneath the image. */
  label: string;
  /** Alternative text when it differs from the label. */
  alt?: string;
  width?: number;
  height?: number;
}

interface ImageLightboxProps {
  /** One surface's stacking level, label type and motion, set through the variables of image-lightbox.css. */
  className?: string;
  closeLabel: string;
  /** A second line beneath the label, such as the image's size. */
  describe?(image: LightboxImage): string;
  /**
   * Full-inventory image slots; null disables navigation to unloaded neighbors. The current index must be loaded,
   * and the caller fills missing pages promptly.
   */
  images: readonly (LightboxImage | null)[];
  /** Current image index; null closes the lightbox. */
  index: number | null;
  onClose(): void;
  onNavigate(index: number): void;
  overlayClassName?: string;
}

/**
 * Fullscreen transparent lightbox with centered bounded media and floating glass controls. Radix handles focus
 * trapping and Escape; add arrow keys, horizontal swipes, adjacent-image prefetch, and directional transitions.
 */
export function ImageLightbox({
  className,
  closeLabel,
  describe,
  images,
  index,
  onClose,
  onNavigate,
  overlayClassName,
}: ImageLightboxProps) {
  const t = useTranslations(uiMessages);
  const image = index === null ? undefined : images[index] ?? undefined;
  const canNavigate = (target: number) => (
    target >= 0 && target < images.length && images[target] !== null
  );
  const hasNavigation = images.reduce(
    (count, candidate) => (candidate === null ? count : count + 1),
    0,
  ) > 1;

  const [direction, setDirection] = useState<-1 | 0 | 1>(0);
  const [leaving, setLeaving] = useState<LightboxImage | null>(null);
  const [readyUrl, setReadyUrl] = useState<string | null>(null);
  const imageReady = readyUrl === image?.url;
  // Navigation is the only index writer while open; keep intent ahead of image commits.
  const navigationIndexRef = useRef<number | null>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);

  const close = () => {
    navigationIndexRef.current = null;
    setLeaving(null);
    setReadyUrl(null);
    setDirection(0);
    onClose();
  };

  const navigate = (direction: -1 | 1) => {
    if (index === null) return;
    const target = (navigationIndexRef.current ?? index) + direction;
    if (!canNavigate(target)) return;
    navigationIndexRef.current = target;
    if (imageRef.current?.complete && imageRef.current.naturalWidth > 0) {
      setLeaving(image ?? null);
    }
    setDirection(direction);
    onNavigate(target);
  };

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
      navigate(event.key === 'ArrowRight' ? 1 : -1);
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
    navigate(deltaX < 0 ? 1 : -1);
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
          className={cn('c-image-lightbox', className)}
          overlayClassName={cn('c-image-lightbox__overlay', overlayClassName)}
          closeLabel={closeLabel}
          {...(describe ? {} : { 'aria-describedby': undefined })}
          onClick={handleBackdropClick}
          onKeyDown={handleKeyDown}
          style={{ '--lightbox-direction': direction } as CSSProperties}
        >
          <div
            className="c-image-lightbox__stage"
            onClick={handleBackdropClick}
            onTouchStart={handleTouchStart}
            onTouchEnd={handleTouchEnd}
          >
            {leaving !== null && leaving.url !== image.url ? (
              /* Hold the last decoded image until its replacement is ready. */
              <img
                key={`leaving-${leaving.url}`}
                className={`c-image-lightbox__image${imageReady ? ' c-image-lightbox__image--leaving' : ''}`}
                src={leaving.url}
                width={leaving.width}
                height={leaving.height}
                alt=""
                aria-hidden="true"
                draggable={false}
              />
            ) : null}
            <img
              key={image.url}
              ref={imageRef}
              className={`c-image-lightbox__image ${imageReady ? 'c-image-lightbox__image--in' : 'c-image-lightbox__image--pending'}`}
              src={image.url}
              width={image.width}
              height={image.height}
              alt={image.alt ?? image.label}
              decoding="async"
              draggable={false}
              onLoad={() => setReadyUrl(image.url)}
              onError={() => setReadyUrl(image.url)}
              onAnimationEnd={() => setLeaving(null)}
            />
          </div>
          <div className="c-image-lightbox__chrome">
            <div className="c-image-lightbox__caption">
              <DialogTitle className="c-image-lightbox__label">
                {image.label}
              </DialogTitle>
              {describe ? (
                <DialogDescription className="c-image-lightbox__description">
                  {describe(image)}
                </DialogDescription>
              ) : null}
            </div>
            {hasNavigation ? (
              <div className="c-image-lightbox__controls">
                <button
                  className="c-image-lightbox__nav"
                  type="button"
                  aria-label={t('previousImage')}
                  disabled={!canNavigate(index - 1)}
                  onClick={() => navigate(-1)}
                >
                  <ChevronLeft aria-hidden="true" />
                </button>
                <span className="c-image-lightbox__counter">
                  {index + 1} / {images.length}
                </span>
                <button
                  className="c-image-lightbox__nav"
                  type="button"
                  aria-label={t('nextImage')}
                  disabled={!canNavigate(index + 1)}
                  onClick={() => navigate(1)}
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
