'use client';

import dynamic from 'next/dynamic';
import { useMemo } from 'react';

import {
  postEmbedClose,
} from '@daoyuan/catalog/embed/ui/modal-bridge';
import {
  workshopModalAssetCodecV4,
} from '@daoyuan/catalog/modal/asset';
import { ModalFrame } from '@daoyuan/catalog/modal/frame';
import {
  ModalMedia,
  type ModalMediaGroup,
  type ModalMediaRenderRequest,
} from '@daoyuan/catalog/modal/media';

const SafeMarkdown = dynamic(() => (
  import('@/modules/registry/ui/SafeMarkdown').then((module) => module.SafeMarkdown)
));

type WorkshopModalImage = Readonly<{
  url: string;
  label: string;
}>;

export type WorkshopModalContentProps = Readonly<{
  asset: unknown;
  detailHref?: string;
}>;

function renderWorkshopImage(request: ModalMediaRenderRequest<WorkshopModalImage>) {
  return (
    // ReleaseDocument image URLs point at immutable, verified CDN objects.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={request.image.url}
      alt={request.alt}
      className={request.className}
      style={request.style}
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

/** Workshop-only projection over the shared Frame, Media, and embed close path. */
export function WorkshopModalContent({
  asset,
  detailHref,
}: WorkshopModalContentProps) {
  const data = useMemo(
    () => workshopModalAssetCodecV4.decode(asset).data,
    [asset],
  );
  const images = useMemo<readonly WorkshopModalImage[]>(() => (
    data.document.images.map((image, index) => ({
      url: image.url,
      label: image.comment ?? image.theme ?? `${data.document.displayName} 图片 ${index + 1}`,
    }))
  ), [data.document.displayName, data.document.images]);
  const groups = useMemo<readonly ModalMediaGroup<WorkshopModalImage>[]>(() => ([{
    id: 'images',
    label: '图片',
    images,
  }]), [images]);
  const entryTypeLabel = data.entryType === 'character' ? '角色' : '世界书';
  const displayName = data.document.displayName;

  return (
    <ModalFrame
      ariaLabel={displayName}
      onRequestClose={postEmbedClose}
      dialogClassName="c-workshop-modal"
      controlsClassName="c-workshop-modal__controls"
      closeButtonClassName="c-workshop-modal__close"
      controls={detailHref ? (
        <a
          className="c-workshop-modal__detail-link"
          href={detailHref}
          target="_blank"
          rel="noopener noreferrer"
        >
          在 Workshop 查看此版本
          <span className="sr-only">（在新窗口打开）</span>
        </a>
      ) : null}
    >
      <div className="c-workshop-modal__layout">
        <ModalMedia
          className="c-workshop-modal__media"
          imageClassName="c-workshop-modal__image"
          label={displayName}
          groups={groups}
          renderImage={renderWorkshopImage}
          fallback={(
            <span
              className="c-workshop-modal__image-fallback"
              role="img"
              aria-label={`${displayName} 图片不可用`}
            >
              {displayName.slice(0, 2)}
            </span>
          )}
        />
        <article className="c-workshop-modal__content">
          <header className="c-workshop-modal__header">
            <span className="c-workshop-modal__badge">{entryTypeLabel}</span>
            <h1 className="c-workshop-modal__title">{displayName}</h1>
          </header>
          {data.document.worldbook.content.length > 0 ? (
            <SafeMarkdown
              className="c-workshop-modal__markdown"
              source={data.document.worldbook.content}
              allowedImageUrls={data.document.images.map((image) => image.url)}
              fragmentIdPrefix={`workshop-modal-${data.entryId}-`}
            />
          ) : (
            <p className="c-workshop-modal__empty" role="status">此词条暂无正文。</p>
          )}
        </article>
      </div>
    </ModalFrame>
  );
}
