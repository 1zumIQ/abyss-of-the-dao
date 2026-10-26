'use client';

import type { ManagedImageAsset } from '@daoyuan/content/images';
import type { ModalMediaRenderRequest } from '@daoyuan/content/modal/media';
import type { ModalPortraitPreviewRenderRequest } from '@daoyuan/content/modal/portrait-controls';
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
const prefetchedThumbnails = new Set<string>();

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
      onPointerDown={request.onPointerDown}
      onPointerMove={request.onPointerMove}
      onPointerUp={request.onPointerUp}
      onPointerCancel={request.onPointerCancel}
      onLostPointerCapture={request.onLostPointerCapture}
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

function isSameBrowserResource(
  resourceUrl: string | undefined,
  expectedResourceUrl: string,
) {
  if (!resourceUrl) return false;

  return new URL(resourceUrl, window.location.href).href
    === new URL(expectedResourceUrl, window.location.href).href;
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
      if (
        !isSameBrowserResource(
          decodedImageHandoffFor(previewImage.sourceUrl),
          previewImage.resourceUrl,
        )
        && !prefetchedThumbnails.has(previewImage.resourceUrl)
        && !pendingThumbnails.has(previewImage.resourceUrl)
      ) {
        next = previewImage;
      }
    }
    if (!next) return;

    const { sourceUrl, resourceUrl } = next;
    const image = new window.Image();
    const settle = (loaded: boolean) => {
      if (pendingThumbnails.get(resourceUrl) !== image) return;
      pendingThumbnails.delete(resourceUrl);
      current = undefined;
      if (loaded) prefetchedThumbnails.add(resourceUrl);
      queueMicrotask(startNextThumbnailPrefetch);
    };

    image.decoding = 'async';
    image.fetchPriority = 'low';
    image.onload = () => {
      void (async () => {
        if (typeof image.decode === 'function') {
          try {
            await image.decode();
          } catch {
            // A loaded thumbnail remains cacheable when eager decode is unavailable.
          }
        }
        if (pendingThumbnails.get(resourceUrl) !== image) return;
        recordDecodedImageHandoff(sourceUrl, image.currentSrc || image.src);
        settle(true);
      })();
    };
    image.onerror = () => settle(false);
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
