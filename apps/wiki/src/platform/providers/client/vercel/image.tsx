'use client';

import {
  createNextImageRequest,
  Image,
} from '@daoyuan/ui/image/next';

import { WIKI_IMAGE_QUALITY } from '@/platform/image';

export { Image };
export const getImageRequest = createNextImageRequest(WIKI_IMAGE_QUALITY);
