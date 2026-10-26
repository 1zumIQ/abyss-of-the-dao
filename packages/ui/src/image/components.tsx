'use client';

import {
  forwardRef,
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type ForwardRefExoticComponent,
  type ReactNode,
  type RefAttributes,
} from 'react';

import type {
  DecodedImageHandoff,
  ImageProps,
  ImageRequest,
  ImageRequestOptions,
} from '@daoyuan/ui/image';
import {
  decodedImageHandoffFor,
  recordDecodedImageHandoff,
} from '@daoyuan/ui/image/handoff';
import { useImageAdapter, type ImageAdapter } from '@daoyuan/ui/image/client';

export type ImageSource = Readonly<{
  url: string;
  width?: number;
  height?: number;
  blurDataURL?: string;
}>;

type ImageComponent = ForwardRefExoticComponent<
  ImageProps & RefAttributes<HTMLImageElement>
>;

type ImageResourceProp =
  | 'src'
  | 'width'
  | 'height'
  | 'fill'
  | 'quality'
  | 'placeholder'
  | 'blurDataURL'
  | 'onError';

export type ThumbnailImageProps = Omit<ImageProps, ImageResourceProp> & {
  source?: ImageSource;
  fill?: boolean;
  quality?: number;
  coverAspectRatio?: number;
  fallback?: ReactNode;
  onError?: ImageProps['onError'];
};

type ProgressiveControlledProp = ImageResourceProp
  | 'loading'
  | 'decoding'
  | 'fetchPriority'
  | 'sizes'
  | 'priority'
  | 'preload'
  | 'onLoad';

export type ProgressiveImageProps = Omit<ImageProps, ProgressiveControlledProp> & {
  source?: ImageSource;
  handoff?: DecodedImageHandoff;
  /** Keeps the decoded thumbnail mounted as a compositor-safe backing layer. */
  preserveThumbnail?: boolean;
  /** Presents the decoded backing resource before mounting the full-size image. */
  deferOriginal?: boolean;
  fill?: boolean;
  fallback?: ReactNode;
  loadingFallback?: ReactNode;
  /** Reports the first decoded backing or original layer that can be painted. */
  onPresentationReady?: () => void;
  onLoad?: ImageProps['onLoad'];
  onError?: ImageProps['onError'];
};

const PROGRESSIVE_IMAGE_THUMBNAIL_WIDTH = 256;
const DEFAULT_THUMBNAIL_QUALITY = 75;
const SIZE_SCALE_PRECISION = 1_000_000;

function hasImageDimensions(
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

function sourceSizing(source: ImageSource, fill: boolean) {
  return fill || !hasImageDimensions(source)
    ? { fill: true as const }
    : { width: source.width, height: source.height };
}

function placeholderFor(source: ImageSource) {
  const blurDataURL = source.blurDataURL?.trim();
  return blurDataURL
    ? { placeholder: 'blur' as const, blurDataURL }
    : {};
}

function splitSourceSizeList(sizes: string): string[] {
  const clauses: string[] = [];
  let clauseStart = 0;
  let parenthesisDepth = 0;

  for (let index = 0; index < sizes.length; index += 1) {
    const character = sizes[index];
    if (character === '(') {
      parenthesisDepth += 1;
    } else if (character === ')') {
      parenthesisDepth = Math.max(0, parenthesisDepth - 1);
    } else if (character === ',' && parenthesisDepth === 0) {
      clauses.push(sizes.slice(clauseStart, index));
      clauseStart = index + 1;
    }
  }

  clauses.push(sizes.slice(clauseStart));
  return clauses;
}

function scaleSourceSizeClause(clause: string, scale: number): string {
  const trimmedClause = clause.trim();
  let parenthesisDepth = 0;
  let sourceSizeStart = 0;

  for (let index = 0; index < trimmedClause.length; index += 1) {
    const character = trimmedClause[index];
    if (character === '(') {
      parenthesisDepth += 1;
    } else if (character === ')') {
      parenthesisDepth = Math.max(0, parenthesisDepth - 1);
    } else if (/\s/u.test(character ?? '') && parenthesisDepth === 0) {
      while (/\s/u.test(trimmedClause[index + 1] ?? '')) index += 1;
      sourceSizeStart = index + 1;
    }
  }

  const sourceSize = trimmedClause.slice(sourceSizeStart);
  if (!sourceSize || sourceSize === 'auto') return trimmedClause;

  return [
    trimmedClause.slice(0, sourceSizeStart),
    `calc(${sourceSize} * ${scale})`,
  ].join('');
}

function coverAdjustedSizes(
  sizes: string | undefined,
  source: ImageSource,
  coverAspectRatio: number | undefined,
): string | undefined {
  if (
    !sizes
    || !hasImageDimensions(source)
    || coverAspectRatio === undefined
    || !Number.isFinite(coverAspectRatio)
    || coverAspectRatio <= 0
  ) {
    return sizes;
  }

  const scale = source.width / source.height / coverAspectRatio;
  if (scale <= 1) return sizes;

  const roundedScale = Math.ceil(scale * SIZE_SCALE_PRECISION) / SIZE_SCALE_PRECISION;
  return splitSourceSizeList(sizes)
    .map((clause) => scaleSourceSizeClause(clause, roundedScale))
    .join(', ');
}

export function progressiveImageThumbnailDimensions(
  source: ImageSource,
): Readonly<{ width: number; height: number }> | undefined {
  if (!hasImageDimensions(source)) return undefined;
  return {
    width: PROGRESSIVE_IMAGE_THUMBNAIL_WIDTH,
    height: Math.max(
      1,
      Math.round(PROGRESSIVE_IMAGE_THUMBNAIL_WIDTH * source.height / source.width),
    ),
  };
}

export function createImageComponents(
  Image: ImageComponent,
  getImageRequest: (options: ImageRequestOptions) => ImageRequest,
) {
  const ThumbnailImage = forwardRef<HTMLImageElement, ThumbnailImageProps>(
    function ThumbnailImage({
      source,
      fill = false,
      quality = DEFAULT_THUMBNAIL_QUALITY,
      coverAspectRatio,
      fallback = null,
      sizes,
      onError,
      ...imageProps
    }, ref) {
      const [failedSource, setFailedSource] = useState<string>();
      const sourceUrl = source?.url.trim();

      if (!source || !sourceUrl || failedSource === sourceUrl) return fallback;

      return (
        <Image
          {...imageProps}
          {...sourceSizing(source, fill)}
          {...placeholderFor(source)}
          ref={ref}
          src={sourceUrl}
          sizes={coverAdjustedSizes(sizes, source, coverAspectRatio)}
          quality={quality}
          onError={(event) => {
            setFailedSource(sourceUrl);
            onError?.(event);
          }}
        />
      );
    },
  );

  const ProgressiveImage = forwardRef<HTMLImageElement, ProgressiveImageProps>(
    function ProgressiveImage({
      source,
      handoff,
      preserveThumbnail = false,
      deferOriginal = false,
      fill = false,
      fallback = null,
      loadingFallback = null,
      className,
      style,
      alt,
      onPresentationReady,
      onLoad,
      onError,
      ...imageProps
    }, ref) {
      const [loadedThumbnailSource, setLoadedThumbnailSource] = useState<string>();
      const [failedThumbnailSource, setFailedThumbnailSource] = useState<string>();
      const [failedHandoffResource, setFailedHandoffResource] = useState<string>();
      const [loadedOriginalSource, setLoadedOriginalSource] = useState<string>();
      const [failedOriginalSource, setFailedOriginalSource] = useState<string>();
      const presentedSourceRef = useRef<string | undefined>(undefined);
      const sourceUrl = source?.url.trim();
      const matchingHandoffResource = handoff && handoff.sourceUrl.trim() === sourceUrl
        ? handoff.resourceUrl.trim()
        : undefined;
      const candidateHandoffResource = matchingHandoffResource
        || (sourceUrl ? decodedImageHandoffFor(sourceUrl) : undefined);
      const handoffResource = candidateHandoffResource
        && candidateHandoffResource !== failedHandoffResource
        ? candidateHandoffResource
        : undefined;
      const reportPresentationReady = useCallback(() => {
        if (!sourceUrl || presentedSourceRef.current === sourceUrl) return;
        presentedSourceRef.current = sourceUrl;
        onPresentationReady?.();
      }, [onPresentationReady, sourceUrl]);
      useEffect(() => {
        if (handoffResource) reportPresentationReady();
      }, [handoffResource, reportPresentationReady]);

      if (!source || !sourceUrl || failedOriginalSource === sourceUrl) return fallback;

      const thumbnailDimensions = progressiveImageThumbnailDimensions(source);
      const originalLoaded = loadedOriginalSource === sourceUrl;
      const deterministicThumbnailResource = thumbnailDimensions
        ? getImageRequest({ src: sourceUrl, ...thumbnailDimensions }).src.trim()
        : undefined;
      const thumbnailLoaded = loadedThumbnailSource === sourceUrl || Boolean(handoffResource);
      const thumbnailFailed = failedThumbnailSource === sourceUrl;
      // An explicit handoff comes from a view that may still be painting this
      // decoded resource underneath the modal. Callers that animate image swaps
      // can opt into the same stable backing layer so mobile compositors do not
      // expose an empty frame when the outgoing layer is removed. Registry
      // handoffs have no background view and keep the default lifecycle.
      const preserveThumbnailLayer = preserveThumbnail || Boolean(matchingHandoffResource);
      const originalStyle: CSSProperties | undefined = originalLoaded
        ? style
        : { ...style, opacity: 0 };

      return (
        <>
          {(!originalLoaded || preserveThumbnailLayer) && !thumbnailFailed ? (
            <Image
              {...(thumbnailDimensions ?? { fill: true as const })}
              {...(handoffResource ? {} : placeholderFor(source))}
              key={`thumbnail:${sourceUrl}:${handoffResource ?? deterministicThumbnailResource ?? 'optimized'}`}
              src={handoffResource ?? deterministicThumbnailResource ?? sourceUrl}
              alt={deferOriginal ? alt : ''}
              aria-hidden={deferOriginal ? undefined : 'true'}
              className={className}
              style={style}
              sizes={thumbnailDimensions ? undefined : '16rem'}
              quality={DEFAULT_THUMBNAIL_QUALITY}
              unoptimized={Boolean(handoffResource || deterministicThumbnailResource)}
              loading="eager"
              decoding="async"
              fetchPriority="high"
              data-image-layer="thumbnail"
              onLoad={(event) => {
                recordDecodedImageHandoff(
                  sourceUrl,
                  event.currentTarget.currentSrc || event.currentTarget.src,
                );
                if (!handoffResource) setLoadedThumbnailSource(sourceUrl);
                reportPresentationReady();
              }}
              onError={() => {
                if (handoffResource) setFailedHandoffResource(handoffResource);
                else setFailedThumbnailSource(sourceUrl);
              }}
            />
          ) : null}
          {!originalLoaded && !thumbnailLoaded ? loadingFallback : null}
          {!deferOriginal || thumbnailFailed ? (
            <Image
              {...imageProps}
              {...sourceSizing(source, fill)}
              ref={ref}
              key={`original:${sourceUrl}`}
              src={sourceUrl}
              alt={alt}
              className={className}
              style={originalStyle}
              unoptimized
              loading="eager"
              decoding="async"
              fetchPriority="high"
              data-image-layer="original"
              onLoad={(event) => {
                setLoadedOriginalSource(sourceUrl);
                reportPresentationReady();
                onLoad?.(event);
              }}
              onError={(event) => {
                setFailedOriginalSource(sourceUrl);
                onError?.(event);
              }}
            />
          ) : null}
        </>
      );
    },
  );

  ThumbnailImage.displayName = 'ThumbnailImage';
  ProgressiveImage.displayName = 'ProgressiveImage';

  return Object.freeze({ ThumbnailImage, ProgressiveImage });
}

type ImageComponents = ReturnType<typeof createImageComponents>;

// Every view under one adapter shares its components, so a grid of cards keeps
// one component identity instead of building a set per instance.
const componentsByAdapter = new WeakMap<ImageAdapter, ImageComponents>();

/** Image components over the adapter the App bound for this tree. */
export function useImageComponents(): ImageComponents {
  const adapter = useImageAdapter();
  let components = componentsByAdapter.get(adapter);
  if (!components) {
    components = createImageComponents(adapter.Image, adapter.getImageRequest);
    componentsByAdapter.set(adapter, components);
  }
  return components;
}
