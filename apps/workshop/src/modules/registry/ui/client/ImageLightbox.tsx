'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { KeyboardEvent } from 'react';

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

/** 全屏图片灯箱: radix Dialog 自带焦点圈定与 Esc 关闭,这里补 ←/→ 切换。 */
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
  const handleKeyDown = (event: KeyboardEvent) => {
    if (index === null) return;
    if (event.key === 'ArrowLeft' && canNavigate(index - 1)) {
      event.preventDefault();
      onNavigate(index - 1);
    }
    if (event.key === 'ArrowRight' && canNavigate(index + 1)) {
      event.preventDefault();
      onNavigate(index + 1);
    }
  };

  return (
    <Dialog
      open={image !== undefined}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      {image !== undefined && index !== null ? (
        <DialogContent
          className="c-pub-lightbox"
          closeLabel="关闭图片预览"
          onKeyDown={handleKeyDown}
        >
          <div className="c-pub-lightbox__stage">
            {/* 发布物图片来自不可变 CDN,无需 next/image 优化。 */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              className="c-pub-lightbox__image"
              src={image.url}
              alt={image.label}
              decoding="async"
            />
          </div>
          <div className="c-pub-lightbox__bar">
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
                  onClick={() => onNavigate(index - 1)}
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
                  onClick={() => onNavigate(index + 1)}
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
