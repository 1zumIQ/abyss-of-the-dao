import { getImageProps } from 'next/image';

import type {
  ImageRequest,
  ImageRequestOptions,
} from '@daoyuan/ui/image';

export { default as Image } from 'next/image';

export function createNextImageRequest(quality: number) {
  return function getImageRequest({
    src,
    width,
    height,
  }: ImageRequestOptions): ImageRequest {
    const request = getImageProps({
      src,
      alt: '',
      width,
      height,
      quality,
    }).props;

    return {
      src: request.src,
      ...(request.srcSet ? { srcSet: request.srcSet } : {}),
      ...(request.sizes ? { sizes: request.sizes } : {}),
    };
  };
}
