'use client';

import NextImage from 'next/image';
import { forwardRef } from 'react';

import type { WikiImageProps } from '@/platform/image';

export const WikiImage = forwardRef<HTMLImageElement, WikiImageProps>(
  function WikiImage(props, ref) {
    return <NextImage {...props} ref={ref} />;
  },
);

WikiImage.displayName = 'VercelWikiImage';
