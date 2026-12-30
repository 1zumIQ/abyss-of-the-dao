'use client';

import * as Effect from 'effect/Effect';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork } from '@daoyuan/effect-kit/run';
import type { ManagedImageAsset } from '@daoyuan/content/images';
import type { ModalMediaRenderRequest } from '@daoyuan/modal/media';
import type { ModalPortraitPreviewRenderRequest } from '@daoyuan/modal/portrait-controls';
import type { DecodedImageHandoff, ImageRequest, ImageRequestOptions } from '@daoyuan/ui/image';
import { useImageAdapter } from '@daoyuan/ui/image/client';
import {
  progressiveImageThumbnailDimensions,
  useImageComponents,
} from '@daoyuan/ui/image/components';
import {
  decodedImageHandoffFor,
  recordDecodedImageHandoff,
} from '@daoyuan/ui/image/handoff';

type ImageRequestBuilder = (options: ImageRequestOptions) => ImageRequest;

const pendingThumbnails = new Map<string, HTMLImageElement>();

type WikiModalMediaImageProps<ImageSource extends ManagedImageAsset> = {
  request: ModalMediaRenderRequest<ImageSource>;
  handoff?: DecodedImageHandoff;
};

/** Wiki's provider-aware renderer for the shared modal media owner. */
export function WikiModalMediaImage<ImageSource extends ManagedImageAsset>({
  request,
  handoff,
}: WikiModalMediaImageProps<ImageSource>) {
  const { ProgressiveImage } = useImageComponents();
  return (
    <ProgressiveImage
      key={`${request.presentation}:${request.image.url}`}
      source={request.image}
      handoff={request.presentation === 'main' ? handoff : undefined}
      preserveThumbnail={request.presentation === 'main'}
      deferOriginal={request.deferOriginal}
      alt={request.alt}
      className={request.className}
      fallback={null}
      style={request.style}
      draggable={request.draggable}
      onPresentationReady={request.onPresentationReady}
      onLoad={request.onLoad}
      onError={request.onError}
    />
  );
}

export function resolveWikiModalPreviewImage(
  image: ManagedImageAsset,
  getImageRequest: ImageRequestBuilder,
) {
  const sourceUrl = image.url.trim();
  const dimensions = progressiveImageThumbnailDimensions(image);
  if (!sourceUrl || !dimensions) return undefined;

  return {
    sourceUrl,
    resourceUrl: getImageRequest({ src: sourceUrl, ...dimensions }).src,
    ...dimensions,
  };
}

function hasDecodedPreview(preview: NonNullable<ReturnType<typeof resolveWikiModalPreviewImage>>) {
  const decoded = decodedImageHandoffFor(preview.sourceUrl);
  if (!decoded) return false;

  return new URL(decoded, window.location.href).href
    === new URL(preview.resourceUrl, window.location.href).href;
}

function uniqueManagedImages<ImageSource extends ManagedImageAsset>(
  images: readonly ImageSource[],
) {
  const uniqueImages = new Map<string, ImageSource>();

  for (const image of images) {
    const url = image.url.trim();
    if (url && !uniqueImages.has(url)) uniqueImages.set(url, image);
  }

  return uniqueImages.values();
}

/** Sequentially warms the exact thumbnail resources consumed by modal previews. */
export function prefetchWikiModalImageThumbnails<ImageSource extends ManagedImageAsset>(
  images: readonly ImageSource[],
  getImageRequest: ImageRequestBuilder,
) {
  if (typeof window === 'undefined') return;
  const queue = Array.from(uniqueManagedImages(images));
  let cancelled = false;
  let current: { resourceUrl: string; image: HTMLImageElement } | undefined;

  const startNextThumbnailPrefetch = () => {
    if (cancelled) return;

    let next: ReturnType<typeof resolveWikiModalPreviewImage>;
    while (!next && queue.length > 0) {
      const candidate = queue.shift()!;
      const previewImage = resolveWikiModalPreviewImage(candidate, getImageRequest);
      if (!previewImage) continue;
      if (!hasDecodedPreview(previewImage) && !pendingThumbnails.has(previewImage.resourceUrl)) {
        next = previewImage;
      }
    }
    if (!next) return;

    const { sourceUrl, resourceUrl } = next;
    const image = new window.Image();
    const settle = () => {
      if (pendingThumbnails.get(resourceUrl) !== image) return;
      pendingThumbnails.delete(resourceUrl);
      current = undefined;
      queueMicrotask(startNextThumbnailPrefetch);
    };

    image.decoding = 'async';
    image.fetchPriority = 'low';
    image.onload = () => {
      fork(Effect.gen(function* () {
        if (typeof image.decode === 'function') {
          // A loaded thumbnail remains cacheable when eager decode is unavailable.
          yield* portStep(() => image.decode()).pipe(Effect.ignore);
        }
        if (pendingThumbnails.get(resourceUrl) !== image) return;
        recordDecodedImageHandoff(sourceUrl, image.currentSrc || image.src);
        settle();
      }));
    };
    image.onerror = settle;
    current = { resourceUrl, image };
    pendingThumbnails.set(resourceUrl, image);
    image.src = resourceUrl;
  };

  startNextThumbnailPrefetch();

  return () => {
    cancelled = true;
    queue.length = 0;
    if (!current) return;
    const { resourceUrl, image } = current;
    current = undefined;
    if (pendingThumbnails.get(resourceUrl) === image) pendingThumbnails.delete(resourceUrl);
    image.onload = null;
    image.onerror = null;
    image.src = '';
  };
}

/** Lightweight decoded thumbnail used by the shared index/variant preview. */
export function WikiModalPortraitPreviewImage<ImageSource extends ManagedImageAsset>({
  request,
}: {
  request: ModalPortraitPreviewRenderRequest<ImageSource>;
}) {
  const { Image, getImageRequest } = useImageAdapter();
  const previewImage = resolveWikiModalPreviewImage(request.image, getImageRequest);
  if (!previewImage) return null;

  // Lazy images in a clipped rail are still near the viewport. Keep cold
  // previews on their inline placeholders during the main portrait reveal.
  if (request.defer && !hasDecodedPreview(previewImage)) {
    return (
      <span
        aria-hidden="true"
        className={request.className}
        style={{ background: `center / cover url("${request.image.blurDataURL}")` }}
      />
    );
  }

  return (
    <Image
      width={previewImage.width}
      height={previewImage.height}
      src={previewImage.resourceUrl}
      alt=""
      className={request.className}
      placeholder="blur"
      blurDataURL={request.image.blurDataURL}
      unoptimized
      loading={request.loading}
      fetchPriority="low"
      decoding="async"
      onLoad={(event) => {
        recordDecodedImageHandoff(
          previewImage.sourceUrl,
          event.currentTarget.currentSrc || previewImage.resourceUrl,
        );
      }}
    />
  );
}
