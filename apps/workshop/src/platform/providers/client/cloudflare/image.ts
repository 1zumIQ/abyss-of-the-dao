'use client';

import { createImageAdapter } from '@daoyuan/ui/image/client';
import {
  buildCloudflareImageUrl,
  CLOUDFLARE_IMAGE_DEVICE_WIDTHS,
  CLOUDFLARE_IMAGE_SOURCE_PREFIX,
  CLOUDFLARE_IMAGE_WIDTHS,
} from '@daoyuan/ui/image/cloudflare';

export const { Image, getImageRequest } = createImageAdapter({
  widths: CLOUDFLARE_IMAGE_WIDTHS,
  deviceWidths: CLOUDFLARE_IMAGE_DEVICE_WIDTHS,
  resolveSource(src) {
    let url: URL;
    try {
      url = new URL(src);
    } catch {
      return null;
    }
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    const pathname = url.pathname.slice(1);
    // The Wiki endpoint validates the complete immutable identity before I/O.
    return /^packages\/[^/]+\/(?:releases\/[^/]+\/)?assets\/[a-f0-9]{64}\.webp$/u.test(pathname)
      ? `${CLOUDFLARE_IMAGE_SOURCE_PREFIX}${pathname}`
      : null;
  },
  buildUrl: buildCloudflareImageUrl,
});
