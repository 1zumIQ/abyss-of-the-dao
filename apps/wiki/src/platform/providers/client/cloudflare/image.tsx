'use client';

import { createImageAdapter } from '@daoyuan/ui/image/client';

import {
  buildCloudflareWikiImageUrl,
  resolveCloudflareWikiImageSource,
  WIKI_IMAGE_DEVICE_WIDTHS,
  WIKI_IMAGE_WIDTHS,
} from '@/platform/image';

export const { Image, getImageRequest } = createImageAdapter({
  widths: WIKI_IMAGE_WIDTHS,
  deviceWidths: WIKI_IMAGE_DEVICE_WIDTHS,
  resolveSource: resolveCloudflareWikiImageSource,
  buildUrl: buildCloudflareWikiImageUrl,
});
