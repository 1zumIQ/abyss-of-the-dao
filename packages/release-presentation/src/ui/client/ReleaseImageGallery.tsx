'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';

import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type CSSProperties,
} from 'react';

import { getRootFontSize } from '@daoyuan/ui/grid-geometry';
import { ImageLightbox, type LightboxImage } from '@daoyuan/ui/image-lightbox';
import { prefersReducedMotion } from '@daoyuan/ui/reduced-motion';

type ReleaseGalleryImage = LightboxImage & Readonly<{
  /** Thumbnail DOM anchor for exact deep-link scrolling. */
  anchorId?: string;
}>;

interface ReleaseImageGalleryProps {
  /** Image slots in full inventory order; null renders an unloaded placeholder. */
  images: readonly (ReleaseGalleryImage | null)[];
  onNeedImage?(index: number): void;
}

/** Enable horizontal virtualization above this count; render smaller inventories directly. */
const VIRTUALIZATION_THRESHOLD = 24;
/** Estimated geometry matches release-content.css and is replaced by measured dimensions. */
const GALLERY_GAP_REM = 0.75;
const ESTIMATED_THUMB_WIDTH_REM = 10.75;

type GalleryItemStyle = CSSProperties & {
  '--virtual-item-start'?: string;
};

/**
 * Horizontal thumbnail strip with consistent height and responsive width. Arrow buttons advance by viewport;
 * clicking opens the fullscreen lightbox with full-inventory counts.
 */
export function ReleaseImageGallery({ images, onNeedImage }: ReleaseImageGalleryProps) {
  const t = useTranslations(releasePresentationMessages);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [atScrollStart, setAtScrollStart] = useState(true);
  const [atScrollEnd, setAtScrollEnd] = useState(true);
  const [scrollable, setScrollable] = useState(false);
  const isVirtualizing = images.length > VIRTUALIZATION_THRESHOLD;

  // Keep the library hook visible so React Compiler recognizes its mutable layout API.
  const virtualizer = useVirtualizer<
    HTMLDivElement,
    HTMLDivElement | HTMLButtonElement
  >({
    count: images.length,
    enabled: isVirtualizing,
    // SSR and the first unmeasured frame mount only the initial viewport window.
    initialRect: { width: 1024, height: 160 },
    getScrollElement: () => viewportRef.current,
    estimateSize: () => ESTIMATED_THUMB_WIDTH_REM * getRootFontSize(),
    overscan: 4,
    horizontal: true,
    gap: GALLERY_GAP_REM * getRootFontSize(),
  });

  // The visible strip includes a short overscan. The lightbox can move
  // independently, so it asks for its own missing neighbour first.
  const windowItems = virtualizer.getVirtualItems();
  const missing = onNeedImage && (selectedIndex === null
    ? windowItems.find(({ index }) => images[index] === null)?.index
    : [selectedIndex - 1, selectedIndex + 1].find((index) => images[index] === null));
  const request = useEffectEvent((index: number) => onNeedImage?.(index));
  useEffect(() => {
    if (missing !== undefined) request(missing);
  }, [missing]);

  const syncScrollState = useCallback(() => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const maxScrollLeft = viewport.scrollWidth - viewport.clientWidth;
    setScrollable(maxScrollLeft > 1);
    setAtScrollStart(viewport.scrollLeft <= 1);
    setAtScrollEnd(viewport.scrollLeft >= maxScrollLeft - 1);
  }, []);

  useEffect(() => {
    const viewport = viewportRef.current;
    if (!viewport) return undefined;
    syncScrollState();
    const observer = typeof ResizeObserver === 'undefined'
      ? null
      : new ResizeObserver(syncScrollState);
    observer?.observe(viewport);
    // Lazy images may expand track width without changing viewport size, so observe
    // track dimensions too; otherwise navigation buttons wait for all images to load.
    const track = viewport.firstElementChild;
    if (track instanceof HTMLElement) observer?.observe(track);
    return () => observer?.disconnect();
  }, [images.length, isVirtualizing, syncScrollState]);

  const scrollByViewport = (direction: -1 | 1) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    viewport.scrollBy({
      left: direction * viewport.clientWidth,
      behavior: prefersReducedMotion() ? 'auto' : 'smooth',
    });
  };

  const renderThumb = (index: number) => {
    const image = images[index];
    if (!image) {
      return (
        <div
          aria-hidden="true"
          className="c-pub-gallery__thumb c-pub-gallery__thumb--pending"
          key={`pending-${index}`}
        />
      );
    }
    return (
      <button
        className="c-pub-gallery__thumb"
        id={image.anchorId}
        key={`${image.url}-${index}`}
        type="button"
        aria-haspopup="dialog"
        onClick={() => setSelectedIndex(index)}
      >
        {/* Immutable CDN URLs use plain images; the overlay label owns the accessible name. */}
        <img
          src={image.url}
          width={image.width}
          height={image.height}
          style={{
            aspectRatio: `auto ${image.width && image.height
              ? `${image.width} / ${image.height}`
              : '4 / 3'}`,
          }}
          alt=""
          loading="lazy"
          decoding="async"
        />
        <span className="c-pub-gallery__label">{image.label}</span>
      </button>
    );
  };

  return (
    <>
      <div className="c-pub-gallery">
        <button
          aria-label={t("scroll_images_backward")}
          className="c-pub-gallery__nav c-pub-gallery__nav--previous"
          type="button"
          hidden={!scrollable || atScrollStart}
          onClick={() => scrollByViewport(-1)}
        >
          <ChevronLeft aria-hidden="true" />
        </button>
        <div
          className="c-pub-gallery__viewport"
          ref={viewportRef}
          onScroll={syncScrollState}
        >
          {isVirtualizing ? (
            <div
              className="c-pub-gallery__track"
              style={{ inlineSize: `${virtualizer.getTotalSize()}px` }}
            >
              {windowItems.map((virtualItem) => {
                const itemStyle: GalleryItemStyle = {
                  '--virtual-item-start': `${virtualItem.start}px`,
                };
                return (
                  <div
                    className="c-pub-gallery__item"
                    data-index={virtualItem.index}
                    key={virtualItem.key}
                    ref={virtualizer.measureElement}
                    style={itemStyle}
                  >
                    {renderThumb(virtualItem.index)}
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="c-pub-gallery__track">
              {images.map((_, index) => renderThumb(index))}
            </div>
          )}
        </div>
        <button
          aria-label={t("scroll_images_forward")}
          className="c-pub-gallery__nav c-pub-gallery__nav--next"
          type="button"
          hidden={!scrollable || atScrollEnd}
          onClick={() => scrollByViewport(1)}
        >
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
      <ImageLightbox
        closeLabel={t('close_image_preview')}
        describe={({ width, height }) => (
          width !== undefined && height !== undefined ? `${width} × ${height}` : t('preview_image')
        )}
        images={images}
        index={selectedIndex}
        onClose={() => setSelectedIndex(null)}
        onNavigate={setSelectedIndex}
      />
    </>
  );
}
