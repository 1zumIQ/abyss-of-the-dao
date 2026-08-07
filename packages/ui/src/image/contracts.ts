import type {
  ImgHTMLAttributes,
  ReactEventHandler,
} from 'react';

type NativeImageProps = Omit<
  ImgHTMLAttributes<HTMLImageElement>,
  'alt' | 'height' | 'onError' | 'onLoad' | 'src' | 'srcSet' | 'width'
>;

type ImageSizing =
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

export type ImageProps = NativeImageProps & ImageSizing & {
  src: string;
  alt: string;
  quality?: number;
  unoptimized?: boolean;
  placeholder?: 'empty' | 'blur';
  blurDataURL?: string;
  priority?: boolean;
  preload?: boolean;
  onLoad?: ReactEventHandler<HTMLImageElement>;
  onError?: ReactEventHandler<HTMLImageElement>;
};

export type ImageRequestOptions = Readonly<{
  src: string;
  width: number;
  height: number;
}>;

export type ImageRequest = Readonly<{
  src: string;
  srcSet?: string;
  sizes?: string;
}>;

export type DecodedImageHandoff = Readonly<{
  sourceUrl: string;
  resourceUrl: string;
}>;
