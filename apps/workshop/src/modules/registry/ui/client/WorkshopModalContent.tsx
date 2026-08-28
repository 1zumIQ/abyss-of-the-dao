'use client';

import dynamic from 'next/dynamic';
import { ArrowRight, ExternalLink } from 'lucide-react';
import { useMemo } from 'react';

import {
  postEmbedClose,
} from '@daoyuan/catalog/embed/ui/modal-bridge';
import {
  workshopModalAssetCodecV4,
  type WorkshopModalAssetDataV4,
} from '@daoyuan/catalog/modal/asset';
import { ModalEntryLayout } from '@daoyuan/catalog/modal/entry';
import {
  MODAL_FRAME_ACTION_CLASS_NAME,
} from '@daoyuan/catalog/modal/frame';
import {
  type ModalMediaRenderRequest,
} from '@daoyuan/catalog/modal/media';
import {
  ModalPortraitControls,
  type ModalPortraitPreviewRenderRequest,
  projectCharacterModalImageGroups,
  projectDefaultModalImageGroups,
} from '@daoyuan/catalog/modal/portrait-controls';

const SafeMarkdown = dynamic(() => (
  import('@/modules/registry/ui/SafeMarkdown').then((module) => module.SafeMarkdown)
));

type WorkshopModalSourceImage = WorkshopModalAssetDataV4['document']['images'][number];

type WorkshopModalImage = WorkshopModalSourceImage & Readonly<{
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

function renderWorkshopPreviewImage(
  request: ModalPortraitPreviewRenderRequest<WorkshopModalImage>,
) {
  return (
    // These URLs and optional dimensions have already passed the modal asset codec.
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

/** Workshop-only projection over the shared entry layout and embed close path. */
export function WorkshopModalContent({
  asset,
  detailHref,
}: WorkshopModalContentProps) {
  const data = useMemo(
    () => workshopModalAssetCodecV4.decode(asset).data,
    [asset],
  );
  const images = useMemo<readonly WorkshopModalImage[]>(() => (
    data.document.images.map((image) => ({
      ...image,
      label: image.comment ?? image.theme,
    }))
  ), [data.document.images]);
  const imageGroups = useMemo(() => (
    data.entryType === 'character'
      ? projectCharacterModalImageGroups(images)
      : projectDefaultModalImageGroups(images)
  ), [data.entryType, images]);
  const entryTypeLabel = data.entryType === 'character' ? '角色' : '世界书';
  const displayName = data.document.displayName;

  return (
    <ModalEntryLayout
      ariaLabel={displayName}
      resetKey={`${data.packageId}:${data.version}:${data.entryId}`}
      onRequestClose={postEmbedClose}
      dialogClassName="c-workshop-modal"
      summaryClassName="c-workshop-modal__summary"
      media={images.length > 0 ? {
        label: displayName,
        placement: data.entryType === 'worldbook' ? 'top' : 'side',
        groups: imageGroups,
        renderImage: renderWorkshopImage,
        renderControls: (controls, { isMobileViewport }) => (
          <ModalPortraitControls
            controls={controls}
            isMobileViewport={isMobileViewport}
            renderPreviewImage={renderWorkshopPreviewImage}
          />
        ),
        fallback: (
          <span
            className="c-workshop-modal__image-fallback"
            role="img"
            aria-label={`${displayName} 图片不可用`}
          >
            {displayName.slice(0, 2)}
          </span>
        ),
      } : undefined}
      summary={({ canRevealContent, revealContent }) => (
        <header className="c-workshop-modal__header">
          <span className="c-workshop-modal__badge">{entryTypeLabel}</span>
          <h1 className="c-workshop-modal__title">{displayName}</h1>
          {detailHref || canRevealContent ? (
            <span className="c-modal-entry__summary-actions">
              {detailHref ? (
                <a
                  className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-workshop-modal__detail-action`}
                  href={detailHref}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label="在 Workshop 查看此版本（在新窗口打开）"
                  title="在 Workshop 查看此版本"
                >
                  <ExternalLink aria-hidden="true" />
                </a>
              ) : null}
              {canRevealContent ? (
                <button
                  type="button"
                  className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-modal-entry__expand-action`}
                  aria-label="展开词条正文"
                  title="展开词条正文"
                  onClick={revealContent}
                >
                  <ArrowRight aria-hidden="true" />
                </button>
              ) : null}
            </span>
          ) : null}
        </header>
      )}
    >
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
    </ModalEntryLayout>
  );
}
