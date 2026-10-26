import type { ReactNode } from 'react';
import { createImageAdapter, ImageAdapterProvider } from '@daoyuan/ui/image/client';

// Like the Wiki's image providers, only immutable managed catalog images are
// resized; any other source keeps its URL.
const MANAGED_IMAGE_PATTERN = /\.image\.[a-f0-9]{10}\.webp$/u;

/**
 * An image provider that serves managed images through resized resources, so
 * their thumbnails and originals are distinct resources as in a deployment.
 */
export const testImageAdapter = createImageAdapter({
  widths: [64, 128, 256, 384, 640, 1_080, 1_920],
  deviceWidths: [640, 1_080, 1_920],
  resolveSource: (src) => (MANAGED_IMAGE_PATTERN.test(src) ? src : null),
  buildUrl: (source, width) => `/_test/image?url=${encodeURIComponent(source)}&w=${width}`,
});

export function TestImageAdapterProvider({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <ImageAdapterProvider adapter={testImageAdapter}>
      {children}
    </ImageAdapterProvider>
  );
}
