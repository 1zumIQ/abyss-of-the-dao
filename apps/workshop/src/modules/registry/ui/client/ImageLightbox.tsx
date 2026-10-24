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

interface ImageLightboxProps {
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
              /* Hold the last decoded image until its replacement is ready. */
              /* oxlint-disable-next-line nextjs/no-img-element */
              <img
                key={`leaving-${leaving.url}`}
                className={`c-pub-lightbox__image${imageReady ? ' c-pub-lightbox__image--leaving' : ''}`}
                src={leaving.url}
                width={leaving.width}
                height={leaving.height}
                alt=""
                aria-hidden="true"
                draggable={false}
              />
            ) : null}
            {/* Published media uses immutable CDN URLs and needs no next/image optimization. */}
            {/* oxlint-disable-next-line nextjs/no-img-element */}
            <img
              key={image.url}
              ref={imageRef}
              className={`c-pub-lightbox__image ${imageReady ? 'c-pub-lightbox__image--in' : 'c-pub-lightbox__image--pending'}`}
              src={image.url}
              width={image.width}
              height={image.height}
              alt={image.label}
              decoding="async"
              draggable={false}
              onLoad={() => setReadyUrl(image.url)}
              onError={() => setReadyUrl(image.url)}
              onAnimationEnd={() => setLeaving(null)}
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
                  onClick={() => navigate(-1)}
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
