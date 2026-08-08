'use client';

import { createImageComponents } from '@daoyuan/ui/image/components';
import { Image, getImageRequest } from '#workshop/image';

export const { ProgressiveImage, ThumbnailImage } = createImageComponents(
  Image,
  getImageRequest,
);
export type {
  ImageSource,
  ProgressiveImageProps,
  ThumbnailImageProps,
} from '@daoyuan/ui/image/components';
