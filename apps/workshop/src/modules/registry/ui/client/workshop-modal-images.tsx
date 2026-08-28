'use client';

import type {
  ModalMediaImage,
  ModalMediaRenderRequest,
} from '@daoyuan/catalog/modal/media';
import type {
  ModalPortraitPreviewRenderRequest,
} from '@daoyuan/catalog/modal/portrait-controls';

/**
 * Workshop 条目模态的主图渲染:ReleaseDocument 图片 URL 指向不可变、
 * 已验证的 CDN 对象,尺寸按当前契约可选回填;供嵌入条目模态
 * (WorkshopModalContent)与展示页条目预览模态共用。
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
      onMouseDown={request.onMouseDown}
      onMouseMove={request.onMouseMove}
      onMouseUp={request.onMouseUp}
      onTouchStart={request.onTouchStart}
      onTouchMove={request.onTouchMove}
      onTouchEnd={request.onTouchEnd}
    />
  );
}

/** 立绘控件的悬停/点按预览渲染;URL 与可选尺寸已通过模态资源契约。 */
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
