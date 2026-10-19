'use client';

import type {
  ModalMediaImage,
  ModalMediaRenderRequest,
} from '@daoyuan/catalog/modal/media';
import type {
  ModalPortraitPreviewRenderRequest,
} from '@daoyuan/catalog/modal/portrait-controls';

/**
 * Workshop entry media uses immutable verified ReleaseDocument CDN objects with contract-approved optional
 * dimensions. The embed and release-entry preview share this renderer.
 */
export function renderWorkshopModalImage<Image extends ModalMediaImage>(
  request: ModalMediaRenderRequest<Image>,
) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={request.image.url}
      alt={request.alt}
      className={request.className}
      style={request.style}
      width={request.image.width}
      height={request.image.height}
      loading="eager"
      draggable={request.draggable}
      decoding="async"
      referrerPolicy="no-referrer"
      onLoad={() => {
        request.onPresentationReady();
        request.onLoad();
      }}
      onError={request.onError}
      onPointerDown={request.onPointerDown}
      onPointerMove={request.onPointerMove}
      onPointerUp={request.onPointerUp}
      onPointerCancel={request.onPointerCancel}
      onLostPointerCapture={request.onLostPointerCapture}
    />
  );
}

/** Portrait hover/tap previews use URLs and optional dimensions validated by the modal asset contract. */
export function renderWorkshopModalPreviewImage<Image extends ModalMediaImage>(
  request: ModalPortraitPreviewRenderRequest<Image>,
) {
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={request.image.url}
      alt=""
      className={request.className}
      width={request.image.width}
      height={request.image.height}
      loading={request.loading}
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
    />
  );
}
