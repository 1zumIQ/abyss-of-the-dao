'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from 'react';

import { useWorkshopElementVirtualizer } from './useWorkshopElementVirtualizer';
import { ImageLightbox, type LightboxImage } from './ImageLightbox';

export type ReleaseGalleryImage = LightboxImage & Readonly<{
  /** 缩略图 DOM 锚点;定位深链需要精确滚动到单张图片。 */
  anchorId?: string;
}>;

export interface ReleaseImageGalleryProps {
  /**
   * 按全集顺序排列的槽位;null 表示该位置数据尚未就绪,渲染占位骨架。
   */
  images: readonly (ReleaseGalleryImage | null)[];
}

/** 超过该数量时启用横向虚拟渲染;小清单直接整条渲染。 */
const VIRTUALIZATION_THRESHOLD = 24;
/** 与 registry.css 的条带几何对应的估算值(测量后由实际尺寸修正)。 */
const GALLERY_GAP_REM = 0.75;
const ESTIMATED_THUMB_WIDTH_REM = 10.75;

function rootFontSize(): number {
  if (typeof window === 'undefined') return 16;
  return Number.parseFloat(
    window.getComputedStyle(document.documentElement).fontSize,
  ) || 16;
}

type GalleryItemStyle = CSSProperties & {
  '--virtual-item-start'?: string;
};

/**
 * 横向虚拟缩略图条带:统一视觉高度、宽度随图片宽高比自适应,
 * 左右按钮按视口步进滚动,点开进入全屏灯箱(全集计数)。
 */
export function ReleaseImageGallery({ images }: ReleaseImageGalleryProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [atScrollStart, setAtScrollStart] = useState(true);
  const [atScrollEnd, setAtScrollEnd] = useState(true);
  const [scrollable, setScrollable] = useState(false);
  const isVirtualizing = images.length > VIRTUALIZATION_THRESHOLD;

  const virtualizer = useWorkshopElementVirtualizer<
    HTMLDivElement,
    HTMLDivElement | HTMLButtonElement
  >({
    count: images.length,
    enabled: isVirtualizing,
    // SSR 和首次测量前也只挂载首屏窗口,不回退到加载全集。
    initialRect: { width: 1024, height: 160 },
    getScrollElement: () => viewportRef.current,
    estimateSize: () => ESTIMATED_THUMB_WIDTH_REM * rootFontSize(),
    overscan: 4,
    horizontal: true,
    gap: GALLERY_GAP_REM * rootFontSize(),
  });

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
    // 懒加载图片会增大轨道宽度而不改变视口尺寸,轨道也要纳入观察,
    // 否则导航按钮在图片加载完成前不会出现。
    const track = viewport.firstElementChild;
    if (track instanceof HTMLElement) observer?.observe(track);
    return () => observer?.disconnect();
  }, [images.length, isVirtualizing, syncScrollState]);

  const scrollByViewport = (direction: -1 | 1) => {
    const viewport = viewportRef.current;
    if (!viewport) return;
    const reducedMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    viewport.scrollBy({
      left: direction * viewport.clientWidth,
      behavior: reducedMotion ? 'auto' : 'smooth',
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
        {/* 不可变 CDN URL,plain img 即可;可访问名由 label 浮层提供。 */}
        {/* eslint-disable-next-line @next/next/no-img-element */}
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
          aria-label="向前滚动图片"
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
              {virtualizer.getVirtualItems().map((virtualItem) => {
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
          aria-label="向后滚动图片"
          className="c-pub-gallery__nav c-pub-gallery__nav--next"
          type="button"
          hidden={!scrollable || atScrollEnd}
          onClick={() => scrollByViewport(1)}
        >
          <ChevronRight aria-hidden="true" />
        </button>
      </div>
      <ImageLightbox
        images={images}
        index={selectedIndex}
        onClose={() => setSelectedIndex(null)}
        onNavigate={setSelectedIndex}
      />
    </>
  );
}
