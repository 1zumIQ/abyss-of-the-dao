'use client';

import { forwardRef, useState } from 'react';
import {
  hasWikiPortraitDimensions,
  type WikiPortraitSource,
} from '@/modules/catalog/character/contracts';
import {
  WikiImage as Image,
  type WikiImageProps as ImageProps,
} from '@/platform/image/client';
import { coverAdjustedImageSizes } from './cover-image-sizes';
import {
  forgetOriginalCharacterPortraitLoaded,
  markOriginalCharacterPortraitLoaded,
  rememberCharacterPortraitThumbnail,
} from './character-portrait-load-state';

type ControlledImageProp =
  | 'src'
  | 'alt'
  | 'width'
  | 'height'
  | 'fill'
  | 'quality'
  | 'sizes'
  | 'unoptimized'
  | 'placeholder'
  | 'blurDataURL'
  | 'onLoad'
  | 'onError';

type CharacterPortraitImageBaseProps = Omit<ImageProps, ControlledImageProp> & {
  portrait?: WikiPortraitSource;
  alt: string;
  fallbackText?: string;
  fallbackClassName?: string;
  onLoad?: ImageProps['onLoad'];
  onError?: ImageProps['onError'];
};

export type CharacterPortraitImageProps = CharacterPortraitImageBaseProps & (
  | {
    delivery: 'thumbnail';
    sizes: string;
    /** Width divided by height for an object-fit: cover container. */
    coverAspectRatio?: number;
  }
  | {
    delivery: 'original';
    sizes?: never;
    coverAspectRatio?: never;
  }
);

function reusableThumbnailUrl(image: HTMLImageElement) {
  const currentSrc = image.currentSrc || image.src;
  // Preserve the browser-selected request URL so the modal reuses the same
  // decoded resource instead of letting Next.js version a relative URL again.
  return currentSrc ? new URL(currentSrc, window.location.href).href : '';
}

export const CharacterPortraitImage = forwardRef<
  HTMLImageElement,
  CharacterPortraitImageProps
>(function CharacterPortraitImage({
  portrait,
  delivery,
  alt,
  fallbackText,
  fallbackClassName,
  className,
  onLoad,
  onError,
  sizes,
  coverAspectRatio,
  ...imageProps
}, ref) {
  const [failedUrl, setFailedUrl] = useState<string>();
  const failed = Boolean(portrait && failedUrl === portrait.url);

  if (!portrait || failed) {
    const text = fallbackText ?? alt.trim().slice(0, 2);
    return (
      <div
        className={['c-text-avatar', className, fallbackClassName].filter(Boolean).join(' ')}
        role={alt ? 'img' : undefined}
        aria-label={alt || undefined}
        aria-hidden={alt ? undefined : 'true'}
      >
        {text}
      </div>
    );
  }

  const blurDataURL = delivery === 'thumbnail'
    ? portrait.blurDataURL?.trim() || undefined
    : undefined;
  const sizingProps = hasWikiPortraitDimensions(portrait)
    ? { width: portrait.width, height: portrait.height }
    : { fill: true as const };
  const deliveryProps = delivery === 'thumbnail'
    ? {
        quality: 75 as const,
        sizes: coverAdjustedImageSizes(sizes, portrait, coverAspectRatio),
      }
    : { unoptimized: true };
  const placeholderProps = blurDataURL
    ? { placeholder: 'blur' as const, blurDataURL }
    : {};

  return (
    <Image
      {...imageProps}
      {...sizingProps}
      {...deliveryProps}
      {...placeholderProps}
      ref={ref}
      src={portrait.url}
      alt={alt}
      className={className}
      onLoad={(event) => {
        if (delivery === 'thumbnail') {
          rememberCharacterPortraitThumbnail(portrait.url, reusableThumbnailUrl(event.currentTarget));
        } else {
          markOriginalCharacterPortraitLoaded(portrait.url);
        }
        onLoad?.(event);
      }}
      onError={(event) => {
        if (delivery === 'original') forgetOriginalCharacterPortraitLoaded(portrait.url);
        setFailedUrl(portrait.url);
        onError?.(event);
      }}
    />
  );
});

CharacterPortraitImage.displayName = 'CharacterPortraitImage';
