'use client';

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
   * 全集槽位;null 表示该位置的数据尚未就绪(相邻槽位未就绪时禁用导航,
   * 由调用方负责尽快补齐)。至少要求当前下标非空。
   */
  images: readonly (LightboxImage | null)[];
  /** 当前展示的图片下标;null 表示关闭。 */
  index: number | null;
  onClose(): void;
  onNavigate(index: number): void;
}

/** 切换方向:1 前进、-1 后退、0 初次打开(仅缩放淡入,不做横向位移)。 */
type LightboxDirection = -1 | 0 | 1;

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)';

function reducedMotionQuery(): MediaQueryList | null {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return null;
  }
  return window.matchMedia(REDUCED_MOTION_QUERY);
}

/**
 * 沉浸式全屏灯箱:内容层铺满视口且自身透明,画面以 max 约束完整居中落位,
 * chrome 为浮动玻璃控件。radix Dialog 自带焦点圈定与 Esc 关闭,
 * 这里补 ←/→ 键与触摸滑动切换、相邻图预取和方向感知的转场。
 */
export function ImageLightbox({
  images,
  index,
  onClose,
  onNavigate,
}: ImageLightboxProps) {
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

  // 偏好在灯箱打开期间也可能改变。进入 reduce 时立即移除正在离场的画面；
  // 否则 CSS 关闭 animation 后不会再产生 animationend 来清理它。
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

  // 预取相邻图片,让方向键/滑动的转场不被加载打断。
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

  // 内容层覆盖整个视口,点按画面以外的区域即关闭。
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
    // 仅响应明确的横向滑动,避免与点按关闭、纵向滚动手势混淆。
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
          closeLabel="关闭图片预览"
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
              /* 转场中的离场画面,与入场画面叠放做交叉过渡。 */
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
            {/* 发布物图片来自不可变 CDN,无需 next/image 优化。 */}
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
                  : '预览图片'}
              </DialogDescription>
            </div>
            {hasNavigation ? (
              <div className="c-pub-lightbox__controls">
                <button
                  className="c-pub-lightbox__nav"
                  type="button"
                  aria-label="上一张图片"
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
                  aria-label="下一张图片"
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
