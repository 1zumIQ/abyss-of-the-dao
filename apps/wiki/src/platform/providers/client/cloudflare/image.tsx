'use client';

/* eslint-disable @next/next/no-img-element -- Unoptimized delivery intentionally bypasses image services. */

import { Image as UnpicImage } from '@unpic/react/base';
import {
  forwardRef,
  useState,
  type CSSProperties,
} from 'react';

import {
  buildCloudflareWikiImageUrl,
  resolveCloudflareWikiImageSource,
  responsiveWikiImageWidths,
  type WikiImageProps,
  WIKI_IMAGE_WIDTHS,
} from '@/platform/image';

type CloudflareImageOperations = Readonly<{
  width?: number | string;
}>;

function cloudflareImageUrl(
  source: string | URL,
  operations: CloudflareImageOperations,
): string {
  const requestedWidth = operations.width === undefined
    ? WIKI_IMAGE_WIDTHS.at(-1)!
    : Number(operations.width);
  const imageUrl = buildCloudflareWikiImageUrl(source.toString(), requestedWidth);
  if (!imageUrl) {
    throw new TypeError('Cloudflare image transformation requires a valid source and width.');
  }
  return imageUrl;
}

function imageStyle(
  fill: boolean,
  blurred: boolean,
  blurDataURL: string | undefined,
  style: CSSProperties | undefined,
): CSSProperties {
  return {
    ...(fill ? {
      position: 'absolute',
      width: '100%',
      height: '100%',
      inset: 0,
    } : {}),
    color: 'transparent',
    ...style,
    ...(blurred && blurDataURL ? {
      backgroundImage: `url("${blurDataURL}")`,
      backgroundPosition: '50% 50%',
      backgroundRepeat: 'no-repeat',
      backgroundSize: 'cover',
    } : {}),
  };
}

export const WikiImage = forwardRef<HTMLImageElement, WikiImageProps>(
  function WikiImage({
    src,
    alt,
    width,
    height,
    fill = false,
    quality: _quality,
    unoptimized = false,
    placeholder = 'empty',
    blurDataURL,
    priority = false,
    preload = false,
    loading,
    decoding,
    fetchPriority,
    sizes,
    style,
    onLoad,
    ...imageProps
  }, ref) {
    const [loadedSource, setLoadedSource] = useState<string>();
    const important = priority || preload;
    const resolvedLoading = loading ?? (important ? 'eager' : 'lazy');
    const resolvedDecoding = decoding ?? 'async';
    const resolvedFetchPriority = fetchPriority ?? (important ? 'high' : undefined);
    const resolvedStyle = imageStyle(
      fill,
      placeholder === 'blur' && loadedSource !== src,
      blurDataURL,
      style,
    );
    const handleLoad: NonNullable<WikiImageProps['onLoad']> = (event) => {
      setLoadedSource(src);
      onLoad?.(event);
    };
    const optimizedSource = unoptimized
      ? null
      : resolveCloudflareWikiImageSource(src);

    if (!optimizedSource) {
      return (
        <img
          {...imageProps}
          ref={ref}
          src={src}
          alt={alt}
          width={fill ? undefined : width}
          height={fill ? undefined : height}
          sizes={sizes}
          loading={resolvedLoading}
          decoding={resolvedDecoding}
          fetchPriority={resolvedFetchPriority}
          style={resolvedStyle}
          onLoad={handleLoad}
        />
      );
    }

    const unpicProps = {
      ...imageProps,
      ref,
      src: optimizedSource,
      alt,
      transformer: cloudflareImageUrl,
      breakpoints: [...responsiveWikiImageWidths(sizes)],
      sizes,
      loading: resolvedLoading,
      decoding: resolvedDecoding,
      fetchPriority: resolvedFetchPriority,
      unstyled: true,
      style: resolvedStyle,
      onLoad: handleLoad,
    };

    if (fill) {
      return <UnpicImage {...unpicProps} layout="fullWidth" />;
    }
    if (width === undefined || height === undefined) {
      throw new TypeError('Wiki images require dimensions unless fill is enabled.');
    }

    return (
      <UnpicImage
        {...unpicProps}
        layout="fixed"
        width={width}
        height={height}
      />
    );
  },
);

WikiImage.displayName = 'CloudflareWikiImage';
