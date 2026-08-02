'use client';

import { createImageComponents } from '@daoyuan/ui/image/components';
import { Image } from '#workshop/image';

export const { ProgressiveImage, ThumbnailImage } = createImageComponents(Image);
export type {
  ImageSource,
  ProgressiveImageProps,
  ThumbnailImageProps,
} from '@daoyuan/ui/image/components';
