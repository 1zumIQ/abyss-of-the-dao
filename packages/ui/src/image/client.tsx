'use client';

import { Image as UnpicImage } from '@unpic/react/base';
import {
  createContext,
  forwardRef,
  useCallback,
  useContext,
  useRef,
  useState,
  type CSSProperties,
  type ForwardRefExoticComponent,
  type ReactNode,
  type RefAttributes,
  type SyntheticEvent,
} from 'react';

import type {
  ImageProps,
  ImageRequest,
  ImageRequestOptions,
} from '@daoyuan/ui/image';
import { recordDecodedImageHandoff } from '@daoyuan/ui/image/handoff';
import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';

type ImageOperations = Readonly<{
  width?: number | string;
}>;

export type ImageOptimization = Readonly<{
  widths: readonly number[];
  deviceWidths: readonly number[];
  resolveSource: (src: string) => string | null;
  buildUrl: (source: string, width: number) => string | null;
}>;

export type ImageAdapter = Readonly<{
  Image: ForwardRefExoticComponent<
    ImageProps & RefAttributes<HTMLImageElement>
  >;
  getImageRequest: (options: ImageRequestOptions) => ImageRequest;
}>;

function assertImageDimensions({ width, height }: ImageRequestOptions): void {
  if (
    !Number.isSafeInteger(width)
    || width <= 0
    || !Number.isSafeInteger(height)
    || height <= 0
  ) {
    throw new TypeError('Image requests require positive integer dimensions.');
  }
}

function normalizeWidth(
  requestedWidth: number,
  widths: readonly number[],
): number {
  return widths.find((width) => width >= requestedWidth) ?? widths.at(-1)!;
}

function responsiveWidths(
  sizes: string | undefined,
  optimization: ImageOptimization,
): readonly number[] {
  if (!sizes) return optimization.widths;

  const viewportPercentages = [...sizes.matchAll(/(^|\s)(1?\d?\d)vw/gu)]
    .map((match) => Number.parseInt(match[2]!, 10))
    .filter(Number.isFinite);
  if (viewportPercentages.length === 0) return optimization.widths;

  const smallestRatio = Math.min(...viewportPercentages) / 100;
  const minimumWidth = optimization.deviceWidths[0]! * smallestRatio;
  return optimization.widths.filter((width) => width >= minimumWidth);
}

function optimizedUrl(
  source: string,
  requestedWidth: number,
  optimization: ImageOptimization,
): string {
  const maximumWidth = optimization.widths.at(-1)!;
  const width = normalizeWidth(Math.min(requestedWidth, maximumWidth), optimization.widths);
  const url = optimization.buildUrl(source, width);
  if (!url) {
    throw new TypeError('Image transformation requires a valid source and width.');
  }
  return url;
}

function createSyntheticLoadEvent(
  image: HTMLImageElement,
): SyntheticEvent<HTMLImageElement, Event> {
  const nativeEvent = new Event('load');
  Object.defineProperty(nativeEvent, 'target', {
    writable: false,
    value: image,
  });
  let prevented = false;
  let stopped = false;

  return {
    bubbles: nativeEvent.bubbles,
    cancelable: nativeEvent.cancelable,
    defaultPrevented: nativeEvent.defaultPrevented,
    eventPhase: nativeEvent.eventPhase,
    isTrusted: nativeEvent.isTrusted,
    nativeEvent,
    currentTarget: image,
    target: image,
    timeStamp: nativeEvent.timeStamp,
    type: nativeEvent.type,
    isDefaultPrevented: () => prevented,
    isPropagationStopped: () => stopped,
    persist: () => undefined,
    preventDefault: () => {
      prevented = true;
      nativeEvent.preventDefault();
    },
    stopPropagation: () => {
      stopped = true;
      nativeEvent.stopPropagation();
    },
  };
}

function decodeLoadedImage(image: HTMLImageElement): Effect.Effect<void> {
  if (typeof image.decode !== 'function') return Effect.void;
  return portStep(() => image.decode()).pipe(
    // Match next/image: the image already loaded, and a failed decode does not suppress that load.
    Effect.ignore,
  );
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

export function createImageAdapter(
  optimization?: ImageOptimization,
): ImageAdapter {
  function getImageRequest(options: ImageRequestOptions): ImageRequest {
    assertImageDimensions(options);
    const { src, width } = options;
    const optimizedSource = optimization?.resolveSource(src);
    if (!optimization || !optimizedSource) return { src };

    const maximumWidth = optimization.widths.at(-1)!;
    const widths = [...new Set([width, width * 2].map((candidate) => (
      normalizeWidth(Math.min(candidate, maximumWidth), optimization.widths)
    )))];
    const candidates = widths.map((candidateWidth) => (
      optimizedUrl(optimizedSource, candidateWidth, optimization)
    ));

    return {
      src: candidates.at(-1)!,
      srcSet: candidates
        .map((candidate, index) => `${candidate} ${index + 1}x`)
        .join(', '),
    };
  }

  const transformer = (source: string | URL, operations: ImageOperations) => {
    if (!optimization) {
      throw new TypeError('Image transformation is not configured.');
    }
    return optimizedUrl(
      source.toString(),
      operations.width === undefined
        ? optimization.widths.at(-1)!
        : Number(operations.width),
      optimization,
    );
  };

  const Image = forwardRef<HTMLImageElement, ImageProps>(function Image({
    src,
    alt,
    width,
    height,
    fill = false,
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
    const onLoadRef = useRef(onLoad);
    const pendingLoadRef = useRef<{
      image: HTMLImageElement;
      resource: string;
    } | undefined>(undefined);
    const settledLoadRef = useRef<{
      image: HTMLImageElement;
      resource: string;
    } | undefined>(undefined);
    const requestedAgainRef = useRef<HTMLImageElement>(undefined);
    onLoadRef.current = onLoad;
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
    const settleImageLoad = useCallback((image: HTMLImageElement) => {
      const loadedResource = image.currentSrc || image.src;
      const settledLoad = settledLoadRef.current;
      if (
        !loadedResource
        || (settledLoad?.image === image && settledLoad.resource === loadedResource)
      ) return;

      const pendingLoad = pendingLoadRef.current;
      if (pendingLoad?.image === image && pendingLoad.resource === loadedResource) return;
      const nextPendingLoad = { image, resource: loadedResource };
      pendingLoadRef.current = nextPendingLoad;

      fork(Effect.map(decodeLoadedImage(image), () => {
        if (pendingLoadRef.current !== nextPendingLoad) return;
        pendingLoadRef.current = undefined;
        if (
          !image.isConnected
          || loadedResource !== (image.currentSrc || image.src)
        ) return;

        settledLoadRef.current = nextPendingLoad;
        if (!unoptimized) recordDecodedImageHandoff(src, loadedResource);
        setLoadedSource(src);
        onLoadRef.current?.(createSyntheticLoadEvent(image));
      }));
    }, [src, unoptimized]);
    const handleLoad: NonNullable<ImageProps['onLoad']> = (event) => {
      settleImageLoad(event.currentTarget);
    };
    const setImageRef = useCallback((image: HTMLImageElement | null) => {
      if (typeof ref === 'function') ref(image);
      else if (ref) ref.current = image;

      // Cached images can be complete before React observes a native load event.
      // Decode them through the same path so placeholders and consumers still settle.
      if (!image?.complete) return;
      if (image.naturalWidth > 0) {
        settleImageLoad(image);
        return;
      }
      // A server-rendered image can also fail before hydration attaches `onError`.
      // Requesting it again raises that event; once, since a rerender may reattach this ref.
      const failedSource = image.src;
      if (!failedSource || requestedAgainRef.current === image) return;
      requestedAgainRef.current = image;
      image.src = failedSource;
    }, [ref, settleImageLoad]);
    const optimizedSource = unoptimized
      ? null
      : optimization?.resolveSource(src) ?? null;

    if (!optimization || !optimizedSource) {
      return (
        <img
          {...imageProps}
          ref={setImageRef}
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
      ref: setImageRef,
      src: optimizedSource,
      alt,
      transformer,
      breakpoints: [...responsiveWidths(sizes, optimization)],
      sizes,
      loading: resolvedLoading,
      decoding: resolvedDecoding,
      fetchPriority: resolvedFetchPriority,
      unstyled: true,
      style: resolvedStyle,
      onLoad: handleLoad,
    };

    if (fill) return <UnpicImage {...unpicProps} layout="fullWidth" />;
    if (width === undefined || height === undefined) {
      throw new TypeError('Images require dimensions unless fill is enabled.');
    }

    return (
      <UnpicImage
        {...unpicProps}
        layout="fixed"
        width={width}
        height={height}
      />
    );
  });

  Image.displayName = 'Image';
  return Object.freeze({ Image, getImageRequest });
}

const unoptimizedImageAdapter = createImageAdapter();
const ImageAdapterContext = createContext<ImageAdapter>(unoptimizedImageAdapter);

/** Supplies the deployment's image adapter to package views that render images. */
export function ImageAdapterProvider({
  adapter,
  children,
}: Readonly<{ adapter: ImageAdapter; children: ReactNode }>) {
  return (
    <ImageAdapterContext.Provider value={adapter}>
      {children}
    </ImageAdapterContext.Provider>
  );
}

/** The adapter the App bound for this tree; views outside a provider render unoptimized images. */
export function useImageAdapter(): ImageAdapter {
  return useContext(ImageAdapterContext);
}
