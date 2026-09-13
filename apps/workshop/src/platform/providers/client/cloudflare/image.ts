'use client';

import { createImageAdapter } from '@daoyuan/ui/image/client';

// Keep public asset URLs intact, but settle cached and newly loaded images only
// after decoding. The vinext next/image shim clears its placeholder at load time.
export const { Image, getImageRequest } = createImageAdapter();
