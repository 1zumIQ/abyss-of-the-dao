'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import dynamic from 'next/dynamic';
import { ArrowRight, ExternalLink } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';

import {
  workshopModalAssetCodecV4,
  type WorkshopModalAssetDataV4,
} from '@daoyuan/catalog/modal/asset';
import { ModalEntryLayout } from '@daoyuan/catalog/modal/entry';
import {
  MODAL_FRAME_ACTION_CLASS_NAME,
} from '@daoyuan/catalog/modal/frame';
import {
  ModalPortraitControls,
  projectCharacterModalImageGroups,
  projectDefaultModalImageGroups,
} from '@daoyuan/catalog/modal/portrait-controls';

import {
  renderWorkshopModalImage,
  renderWorkshopModalPreviewImage,
} from './workshop-modal-images';

const SafeMarkdown = dynamic(() => (
  import('@/modules/registry/ui/SafeMarkdown').then((module) => module.SafeMarkdown)
));

type WorkshopModalSourceImage = WorkshopModalAssetDataV4['document']['images'][number];

type WorkshopModalImage = WorkshopModalSourceImage & Readonly<{
  label: string;
}>;

function WorkshopDetailAction({ detailHref }: { detailHref: string }) {
  const t = useTranslations(registryMessages);
  return (
    <a
      className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-workshop-modal__detail-action`}
      href={detailHref}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("view_this_version_in_workshop_opens_in_a_new_window")}
      title={t("view_this_version_in_workshop")}
    >
      <ExternalLink aria-hidden="true" />
    </a>
  );
}

export type WorkshopEntryModalContentProps = Readonly<{
  asset: unknown;
  onRequestClose(): void;
  detailHref?: string;
  allowedImageUrls?: readonly string[];
  renderHeaderMeta?(data: WorkshopModalAssetDataV4): ReactNode;
  renderSummaryMeta?(data: WorkshopModalAssetDataV4): ReactNode;
  renderBodySupplement?(data: WorkshopModalAssetDataV4): ReactNode;
}>;

/**
 * Workshop character/worldbook presentation shared by the embed adapter and
 * the in-page package dialog. Host lifecycle and optional package metadata are
 * injected; frame, media, Markdown, and mobile-cover ownership stay singular.
 */
export function WorkshopEntryModalContent({
  allowedImageUrls,
  asset,
  detailHref,
  onRequestClose,
  renderBodySupplement,
  renderHeaderMeta,
  renderSummaryMeta,
}: WorkshopEntryModalContentProps) {
  const { locale } = useLocale();
  const t = useTranslations(registryMessages);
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
      ? projectCharacterModalImageGroups(images, locale)
      : projectDefaultModalImageGroups(images, locale)
  ), [data.entryType, images, locale]);
  const entryTypeLabel = data.entryType === 'character' ? t("character") : t("worldbook");
  const displayName = data.document.displayName;

  return (
    <ModalEntryLayout
      ariaLabel={displayName}
      resetKey={`${data.packageId}:${data.version}:${data.entryId}`}
      onRequestClose={onRequestClose}
      dialogClassName="c-workshop-modal"
      summaryClassName="c-workshop-modal__summary"
      mobileRevealInSummary
      controls={({ isMobileViewport }) => (!isMobileViewport && detailHref ? (
        <WorkshopDetailAction detailHref={detailHref} />
      ) : null)}
      media={images.length > 0 ? {
        label: displayName,
        placement: data.entryType === 'worldbook' ? 'top' : 'side',
        groups: imageGroups,
        renderImage: renderWorkshopModalImage,
        renderControls: (controls, { isMobileViewport }) => (
          <ModalPortraitControls
            controls={controls}
            isMobileViewport={isMobileViewport}
            renderPreviewImage={renderWorkshopModalPreviewImage}
          />
        ),
        fallback: (
          <span
            className="c-workshop-modal__image-fallback"
            role="img"
            aria-label={t("value_image_unavailable", { value1: displayName })}
          >
            {displayName.slice(0, 2)}
          </span>
        ),
      } : undefined}
      summary={({ canRevealContent, revealContent, isMobileViewport }) => (
        <>
          <header className="c-workshop-modal__header">
            <span className="c-workshop-modal__badge">{entryTypeLabel}</span>
            <h1 className="c-workshop-modal__title">{displayName}</h1>
            {renderHeaderMeta?.(data)}
            {(detailHref && isMobileViewport) || canRevealContent ? (
              <span className="c-modal-entry__summary-actions">
                {detailHref && isMobileViewport ? (
                  <WorkshopDetailAction detailHref={detailHref} />
                ) : null}
                {canRevealContent ? (
                  <button
                    type="button"
                    className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-modal-entry__expand-action`}
                    aria-label={t("expand_entry_content")}
                    title={t("expand_entry_content")}
                    onClick={revealContent}
                  >
                    <ArrowRight aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            ) : null}
          </header>
          {renderSummaryMeta?.(data)}
        </>
      )}
    >
      {data.document.worldbook.content.length > 0 ? (
        <SafeMarkdown
          className="c-workshop-modal__markdown"
          source={data.document.worldbook.content}
          allowedImageUrls={allowedImageUrls ?? data.document.images.map(
            (image) => image.url,
          )}
          fragmentIdPrefix={`workshop-modal-${data.entryId}-`}
        />
      ) : (
        <p className="c-workshop-modal__empty" role="status">{t("this_entry_has_no_content")}</p>
      )}
      {renderBodySupplement?.(data)}
    </ModalEntryLayout>
  );
}
