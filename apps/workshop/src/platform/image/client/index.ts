import { createNextImageRequest } from '@daoyuan/ui/image/next';

export { Image } from '@daoyuan/ui/image/next';
export type {
  ImageProps,
  ImageRequest,
  ImageRequestOptions,
} from '@daoyuan/ui/image';

export const getImageRequest = createNextImageRequest(75);
