'use client';

import type { ReactNode } from 'react';

import { ImageAdapterProvider } from '@daoyuan/ui/image/client';
import { Image, getImageRequest } from '#workshop/provider/image';

const workshopImageAdapter = Object.freeze({ Image, getImageRequest });

/** Binds Workshop's image provider for package views that render images. */
export function WorkshopImageAdapterProvider({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <ImageAdapterProvider adapter={workshopImageAdapter}>
      {children}
    </ImageAdapterProvider>
  );
}
