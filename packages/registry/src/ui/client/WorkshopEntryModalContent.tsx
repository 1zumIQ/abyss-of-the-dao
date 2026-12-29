'use client';

import { DocumentLink } from '@daoyuan/ui/document-link';
import { truncateCodePoints } from '@daoyuan/schema/text';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { ArrowRight, ExternalLink } from 'lucide-react';
import { useMemo, type ReactNode } from 'react';

import type {
  WorkshopModalAssetDataV4,
  WorkshopModalAssetEnvelopeV4,
} from '@daoyuan/domain/modal-asset';
import { ModalEntryLayout } from '@daoyuan/modal/entry';
import {
  MODAL_FRAME_ACTION_CLASS_NAME,
} from '@daoyuan/modal/frame';
import { ModalLoreLayout, MODAL_LORE_CONTROL_CLASS_NAME } from '@daoyuan/modal/lore';
import { ModalMedia } from '@daoyuan/modal/media';
import { ModalPortraitControls } from '@daoyuan/modal/portrait-controls';

import type { ReleaseImagesByUrl } from '@daoyuan/registry/domain/modal-entry-presentation';
import { SafeMarkdown } from '@daoyuan/release-presentation/ui/SafeMarkdown';
import { EntryModalSummaryHead } from '@daoyuan/release-presentation/ui/EntryModalSummaryHead';
import {
  renderWorkshopModalImage,
  renderWorkshopModalPreviewImage,
} from '@daoyuan/release-presentation/ui/client/workshop-modal-images';
import { registryModalAssetPresentation } from './release/kinds/entity';

type WorkshopModalSourceImage = WorkshopModalAssetDataV4['document']['images'][number];

type WorkshopModalImage = WorkshopModalSourceImage & Readonly<{
  label: string;
}>;

function WorkshopDetailAction({ detailHref, className = '' }: { detailHref: string; className?: string }) {
  const t = useTranslations(registryMessages);
  return (
    <DocumentLink
      className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-workshop-modal__detail-action ${className}`.trim()}
      href={detailHref}
      target="_blank"
      rel="noopener noreferrer"
      aria-label={t("view_this_version_in_workshop_opens_in_a_new_window")}
      title={t("view_this_version_in_workshop")}
    >
      <ExternalLink aria-hidden="true" />
    </DocumentLink>
  );
}

type WorkshopEntryModalContentProps = Readonly<{
  /** Validated by whoever read it: the embed page from HTTP, the release session in the page. */
  asset: WorkshopModalAssetEnvelopeV4;
  onRequestClose(): void;
  detailHref?: string;
  imagesByUrl?: ReleaseImagesByUrl;
  renderHeaderMeta?(data: WorkshopModalAssetDataV4): ReactNode;
  renderSummaryMeta?(data: WorkshopModalAssetDataV4): ReactNode;
  renderBodySupplement?(data: WorkshopModalAssetDataV4): ReactNode;
}>;

/**
 * Workshop character/worldbook presentation shared by the embed adapter and
 * the in-page package dialog. Host lifecycle and optional package metadata are
 * injected; frame, media, Markdown, and mobile-cover ownership stay singular.
 * Characters use the shared entry layout; worldbook entries the shared Lore
 * layout the Wiki's Lore Modal draws.
 */
export function WorkshopEntryModalContent({
  imagesByUrl,
  asset,
  detailHref,
  onRequestClose,
  renderBodySupplement,
  renderHeaderMeta,
  renderSummaryMeta,
}: WorkshopEntryModalContentProps) {
  const { locale } = useLocale();
  const t = useTranslations(registryMessages);
  const { data } = asset;
  const images = useMemo<readonly WorkshopModalImage[]>(() => (
    data.document.images.map((image) => ({
      ...image,
      label: image.comment ?? image.theme,
    }))
  ), [data.document.images]);
  const markdownImages = useMemo(
    () => imagesByUrl ?? new Map(images.map((image) => [image.url, image])),
    [imagesByUrl, images],
  );
  const presentation = registryModalAssetPresentation(data.entryType);
  const imageGroups = useMemo(
    () => presentation.groupImages(images, locale),
    [presentation, images, locale],
  );
  const entryTypeLabel = t(presentation.labelKey);
  const displayName = data.document.displayName;
  const body = (
    <>
      {data.document.worldbook.content.length > 0 ? (
        <SafeMarkdown
          className="c-workshop-modal__markdown"
          source={data.document.worldbook.content}
          allowedImageUrls={markdownImages}
          fragmentIdPrefix={`workshop-modal-${data.entryId}-`}
        />
      ) : (
        <p className="c-workshop-modal__empty" role="status">{t("this_entry_has_no_content")}</p>
      )}
      {renderBodySupplement?.(data)}
    </>
  );

  // A worldbook entry is Lore: the Wiki's Lore Modal layout, shared, not a copy.
  if (data.entryType === 'worldbook') {
    const firstGroup = imageGroups.find((group) => group.images.length > 0);
    return (
      <ModalLoreLayout
        ariaLabel={displayName}
        resetKey={`${data.packageId}:${data.version}:${data.entryId}`}
        onRequestClose={onRequestClose}
        title={displayName}
        badges={(
          <>
            <span className="c-lore__badge">{entryTypeLabel}</span>
            {renderHeaderMeta?.(data)}
          </>
        )}
        actions={detailHref ? (
          <WorkshopDetailAction detailHref={detailHref} className={MODAL_LORE_CONTROL_CLASS_NAME} />
        ) : null}
        media={firstGroup ? ({ isMobileViewport }) => (
          <ModalMedia
            label={displayName}
            groups={imageGroups}
            renderImage={renderWorkshopModalImage}
            renderControls={firstGroup.images.length > 1 ? (controls) => (
              <ModalPortraitControls
                controls={controls}
                isMobileViewport={isMobileViewport}
                renderPreviewImage={renderWorkshopModalPreviewImage}
              />
            ) : undefined}
            fallback={(
              <div
                className="c-lore__media-fallback"
                role="img"
                aria-label={t("value_image_unavailable", { value1: displayName })}
              >
                {displayName}
              </div>
            )}
          />
        ) : undefined}
        summary={renderSummaryMeta?.(data)}
      >
        {body}
      </ModalLoreLayout>
    );
  }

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
        placement: 'side',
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
            {truncateCodePoints(displayName, 2)}
          </span>
        ),
      } : undefined}
      summary={({ canRevealContent, revealContent, isMobileViewport }) => (
        <>
          <EntryModalSummaryHead kindLabel={entryTypeLabel} title={displayName}>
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
          </EntryModalSummaryHead>
          {renderSummaryMeta?.(data)}
        </>
      )}
    >
      {body}
    </ModalEntryLayout>
  );
}
