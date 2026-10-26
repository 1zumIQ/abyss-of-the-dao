'use client';

import type { ReactNode } from 'react';
import { ImageAdapterProvider } from '@daoyuan/ui/image/client';
import { getImageRequest, Image } from '#wiki/provider/image';

const wikiImageAdapter = Object.freeze({ Image, getImageRequest });

/** Binds the Wiki's configured image provider for package views that render images. */
export function WikiImageAdapterProvider({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <ImageAdapterProvider adapter={wikiImageAdapter}>
      {children}
    </ImageAdapterProvider>
  );
}
