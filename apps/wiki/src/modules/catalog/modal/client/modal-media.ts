'use client';

import type { CSSProperties } from 'react';
import type { ModalImageSize } from '@/modules/catalog/modal/contracts';

export const DEFAULT_MODAL_MEDIA_ASPECT = 0.667;
const MIN_MODAL_MEDIA_ASPECT = 0.62;
const MAX_MODAL_MEDIA_ASPECT = 0.78;

export type { ModalImageSize } from '@/modules/catalog/modal/contracts';

export type ModalMediaStyle = CSSProperties & {
  '--modal-media-aspect': string;
  '--modal-image-aspect': string;
  '--modal-image-height-ratio': string;
};

export function isValidModalImageSize(size: ModalImageSize | undefined): size is ModalImageSize {
  return Boolean(
    size &&
    Number.isFinite(size.width) &&
    Number.isFinite(size.height) &&
    size.width > 0 &&
    size.height > 0,
  );
}

export function clampModalMediaAspect(width: number, height: number): number {
  if (width <= 0 || height <= 0) return DEFAULT_MODAL_MEDIA_ASPECT;
  return Math.min(MAX_MODAL_MEDIA_ASPECT, Math.max(MIN_MODAL_MEDIA_ASPECT, width / height));
}

export function getModalImageAspect(width: number, height: number): number {
  if (width <= 0 || height <= 0) return DEFAULT_MODAL_MEDIA_ASPECT;
  return width / height;
}

export function getInitialModalMediaAspect(size: ModalImageSize | undefined): number {
  if (!isValidModalImageSize(size)) return DEFAULT_MODAL_MEDIA_ASPECT;
  return clampModalMediaAspect(size.width, size.height);
}

export function getInitialModalImageAspect(size: ModalImageSize | undefined): number {
  if (!isValidModalImageSize(size)) return DEFAULT_MODAL_MEDIA_ASPECT;
  return getModalImageAspect(size.width, size.height);
}

export function formatModalMediaAspect(aspect: number): string {
  return aspect.toFixed(3).replace(/0+$/, '').replace(/\.$/, '');
}

export function getModalMediaStyle(size: ModalImageSize | undefined): ModalMediaStyle {
  const mediaAspect = getInitialModalMediaAspect(size);
  const imageAspect = getInitialModalImageAspect(size);

  return {
    '--modal-media-aspect': formatModalMediaAspect(mediaAspect),
    '--modal-image-aspect': formatModalMediaAspect(imageAspect),
    '--modal-image-height-ratio': formatModalMediaAspect(1 / imageAspect),
  };
}
