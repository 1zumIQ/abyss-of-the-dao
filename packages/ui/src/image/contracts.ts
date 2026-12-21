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

export type ImageSource = Readonly<{
  url: string;
  width?: number;
  height?: number;
  blurDataURL?: string;
}>;

export function hasImageDimensions(
  source: ImageSource | undefined,
): source is ImageSource & { width: number; height: number } {
  if (!source) return false;
  return (
    typeof source.width === 'number'
    && Number.isFinite(source.width)
    && source.width > 0
    && typeof source.height === 'number'
    && Number.isFinite(source.height)
    && source.height > 0
  );
}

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
