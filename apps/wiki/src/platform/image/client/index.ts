'use client';

import { getImageRequest, Image } from '#wiki/provider/image';
import { createImageComponents } from '@daoyuan/ui/image/components';

export { getImageRequest, Image };
export const { ProgressiveImage, ThumbnailImage } = createImageComponents(
  Image,
  getImageRequest,
);
export { progressiveImageThumbnailDimensions } from '@daoyuan/ui/image/components';
export type {
  ImageProps,
  ImageRequest,
  ImageRequestOptions,
} from '@daoyuan/ui/image';
export type {
  ImageSource,
  ProgressiveImageProps,
  ThumbnailImageProps,
} from '@daoyuan/ui/image/components';
