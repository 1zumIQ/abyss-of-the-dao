'use client';

import { createImageAdapter } from '@daoyuan/ui/image/client';
import { CLOUDFLARE_IMAGE_DEVICE_WIDTHS, CLOUDFLARE_IMAGE_WIDTHS } from '@daoyuan/ui/image/cloudflare';

import {
  buildCloudflareWikiImageUrl,
  resolveCloudflareWikiImageSource,
} from '@/platform/image';

export const { Image, getImageRequest } = createImageAdapter({
  widths: CLOUDFLARE_IMAGE_WIDTHS,
  deviceWidths: CLOUDFLARE_IMAGE_DEVICE_WIDTHS,
  resolveSource: resolveCloudflareWikiImageSource,
  buildUrl: buildCloudflareWikiImageUrl,
});
