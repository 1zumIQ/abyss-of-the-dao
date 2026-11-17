import type { ImageCacheProvision } from '@daoyuan/app-manifest/provisions';

import { imageCacheOptions, verifyImageCache } from './verify-image-cache';

/** The deployed Wiki image delivery probe, for `verify image-cache`. */
export const wikiImageCache = {
  options: imageCacheOptions,
  verify: (options) => verifyImageCache(options as ReturnType<typeof imageCacheOptions>),
} satisfies ImageCacheProvision;
