'use client';

import {
  forwardRef,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ForwardRefExoticComponent,
  type ReactNode,
  type RefAttributes,
} from 'react';

import {
  hasImageDimensions,
  type ImageSource,
  type DecodedImageHandoff,
  type ImageProps,
  type ImageRequest,
  type ImageRequestOptions,
} from '@daoyuan/ui/image';
import {
  decodedImageHandoffFor,
  recordDecodedImageHandoff,
} from '@daoyuan/ui/image/handoff';
import { useImageAdapter, type ImageAdapter } from '@daoyuan/ui/image/client';

type ImageComponent = ForwardRefExoticComponent<
  ImageProps & RefAttributes<HTMLImageElement>
>;

type ImageResourceProp =
  | 'src'
  | 'width'
  | 'height'
  | 'fill'
  | 'placeholder'
  | 'blurDataURL'
  | 'onError';

export type ThumbnailImageProps = Omit<ImageProps, ImageResourceProp> & {
  source?: ImageSource;
  fill?: boolean;
  /** The shape of a box that the image covers. With it a lazy image that is not cropped at its sides takes its width from the layout, where the browser can. */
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
const SIZE_SCALE_PRECISION = 1_000_000;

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
  if (!sourceSize) return trimmedClause;

  return [
    trimmedClause.slice(0, sourceSizeStart),
    `calc(${sourceSize} * ${scale})`,
  ].join('');
}

function coverAdjustedSizes(
  sizes: string | undefined,
  source: ImageSource,
  coverAspectRatio: number | undefined,
  lazy: boolean,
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
  // The layout knows the width of the box, but not how much wider an image is that it crops.
  if (scale <= 1) return lazy ? `auto, ${sizes}` : sizes;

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
      coverAspectRatio,
      fallback = null,
      sizes,
      onError,
      ...imageProps
    }, ref) {
      const [failedSource, setFailedSource] = useState<string>();
      // Other sizes would have the browser fetch an image anew that is already there, as its card moves into the first row.
      const [beganLazy] = useState(imageProps.loading === 'lazy');
      const sourceUrl = source?.url.trim();

      if (!source || !sourceUrl || failedSource === sourceUrl) return fallback;

      return (
        <Image
          {...imageProps}
          {...sourceSizing(source, fill)}
          {...placeholderFor(source)}
          ref={ref}
          src={sourceUrl}
          data-image-layer="thumbnail"
          sizes={coverAdjustedSizes(sizes, source, coverAspectRatio, beganLazy)}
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
      // The registry seeds a new view. Its own decode (or a different size
      // decoded elsewhere) must not replace the backing already on screen.
      const candidateHandoffResource = useMemo(() => (
        matchingHandoffResource || (sourceUrl ? decodedImageHandoffFor(sourceUrl) : undefined)
      ), [matchingHandoffResource, sourceUrl]);
      const handoffResource = candidateHandoffResource
        && candidateHandoffResource !== failedHandoffResource
        ? candidateHandoffResource
        : undefined;
      const explicitHandoff = Boolean(matchingHandoffResource && handoffResource);
      // The same handoff can be reused on a return visit after eviction.
      // Only this view's decoded layers can retire the previous portrait.
      const reportPresentationReady = () => {
        if (!sourceUrl || presentedSourceRef.current === sourceUrl) return;
        presentedSourceRef.current = sourceUrl;
        onPresentationReady?.();
      };

      if (!source || !sourceUrl || failedOriginalSource === sourceUrl) return fallback;

      const thumbnailDimensions = progressiveImageThumbnailDimensions(source);
      const originalLoaded = loadedOriginalSource === sourceUrl;
      const deterministicThumbnailResource = !handoffResource && thumbnailDimensions
        ? getImageRequest({ src: sourceUrl, ...thumbnailDimensions }).src.trim()
        : undefined;
      const thumbnailLoaded = loadedThumbnailSource === sourceUrl;
      const thumbnailFailed = failedThumbnailSource === sourceUrl;
      const placeholder = explicitHandoff ? undefined : placeholderFor(source);
      const hasBacking = thumbnailLoaded || explicitHandoff || (handoffResource && placeholder?.blurDataURL);
      // When the original wins the race, there is no thumbnail to fade over.
      const preserveThumbnailLayer = explicitHandoff || (preserveThumbnail && thumbnailLoaded);
      // On a handoff the browser may already be painting the full image.
      // Hiding it until the next decode would briefly downgrade it to a thumbnail.
      const originalStyle: CSSProperties | undefined = originalLoaded || handoffResource
        ? style
        : { ...style, opacity: 0 };

      return (
        <>
          {(!originalLoaded || preserveThumbnailLayer) && !thumbnailFailed ? (
            <Image
              {...(thumbnailDimensions ?? { fill: true as const })}
              {...placeholder}
              key={`thumbnail:${sourceUrl}:${handoffResource ?? deterministicThumbnailResource ?? 'optimized'}`}
              src={handoffResource ?? deterministicThumbnailResource ?? sourceUrl}
              alt={deferOriginal ? alt : ''}
              aria-hidden={deferOriginal ? undefined : 'true'}
              className={className}
              style={style}
              sizes={thumbnailDimensions ? undefined : '16rem'}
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
                setLoadedThumbnailSource(sourceUrl);
                reportPresentationReady();
              }}
              onError={() => {
                if (handoffResource) setFailedHandoffResource(handoffResource);
                else setFailedThumbnailSource(sourceUrl);
              }}
            />
          ) : null}
          {!originalLoaded && !hasBacking ? loadingFallback : null}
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
