import type {
  ImgHTMLAttributes,
  ReactEventHandler,
} from 'react';

import type { WIKI_IMAGE_QUALITY } from './policy';

type NativeImageProps = Omit<
  ImgHTMLAttributes<HTMLImageElement>,
  'alt' | 'height' | 'onError' | 'onLoad' | 'src' | 'srcSet' | 'width'
>;

type WikiImageSizing =
  | {
    width: number;
    height: number;
    fill?: false;
  }
  | {
    fill: true;
    width?: never;
    height?: never;
  };

export type WikiImageProps = NativeImageProps & WikiImageSizing & {
  src: string;
  alt: string;
  quality?: typeof WIKI_IMAGE_QUALITY;
  unoptimized?: boolean;
  placeholder?: 'empty' | 'blur';
  blurDataURL?: string;
  priority?: boolean;
  preload?: boolean;
  onLoad?: ReactEventHandler<HTMLImageElement>;
  onError?: ReactEventHandler<HTMLImageElement>;
};
