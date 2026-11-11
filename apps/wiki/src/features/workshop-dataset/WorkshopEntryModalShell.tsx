'use client';

import { useMemo } from 'react';
import type { Route } from 'next';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { useImageAdapter } from '@daoyuan/ui/image/client';
import { ModalEntryLayout, type ModalEntryMedia } from '@daoyuan/modal/entry';
import { MODAL_FRAME_ACTION_CLASS_NAME } from '@daoyuan/modal/frame';
import { ModalPortraitControls, projectDefaultModalImageGroups } from '@daoyuan/modal/portrait-controls';
import type { ManagedImage } from '@daoyuan/content/images';
import { workshopEntryPath, workshopPackagePath } from '@daoyuan/content/wiki-dataset/routes';
import { EmbedWikiLink } from '@/features/modal/EmbedWikiLink';
import { resolveModalSurface, type ModalSurfaceName } from '@/features/modal/modal-surface';
import { useModalRouteSession } from '@/features/modal/navigation/useModalRouteSession';
import {
  prefetchWikiModalImageThumbnails,
  WikiModalMediaImage,
  WikiModalPortraitPreviewImage,
} from '@/features/modal/WikiModalImage';

import { messages } from './messages';
import type { WorkshopEntryView } from './projection';
import { WorkshopEntryBody } from './WorkshopEntryPage';
import {
  WorkshopEntryFacts,
  WorkshopEntryKindBadge,
  WorkshopFavoriteButton,
  WorkshopProvenance,
  WorkshopSourceBadge,
} from './WorkshopEntryParts';

/**
 * A Workshop character or Lore entry in the route Modal or an embed. It
 * carries no applause, version select or sequence navigation: Workshop
 * entries have no applause identity and belong to no builtin version.
 */
export function WorkshopEntryModalShell({
  view,
  surface = 'default',
}: {
  view: WorkshopEntryView;
  surface?: ModalSurfaceName;
}) {
  const { locale } = useLocale();
  const { getImageRequest } = useImageAdapter();
  const t = useTranslations(messages);
  const { document } = view;
  const canonicalPath = workshopEntryPath(document.kind, document.id) as Route;
  const { routeAdapter, policy } = useMemo(() => resolveModalSurface(surface), [surface]);
  const {
    modalNavigationDepth,
    isOpeningCancelled,
    closeModal,
    goBackToPreviousModalTarget,
  } = useModalRouteSession({
    closeFallbackPath: workshopPackagePath(view.packageId) as Route,
    canonicalPath,
    routeAdapter,
  });
  // Every image in one group; each keeps its authored theme.
  const imageGroups = useMemo(
    () => projectDefaultModalImageGroups(document.images, locale),
    [document.images, locale],
  );
  const media = useMemo<ModalEntryMedia<ManagedImage> | undefined>(() => {
    const imageGroup = imageGroups[0];
    if (!imageGroup) return undefined;
    return {
      label: document.title,
      placement: document.kind === 'lore' ? 'top' : 'side',
      groups: imageGroups,
      renderImage: (request) => <WikiModalMediaImage request={request} />,
      renderControls: imageGroup.images.length > 1
        ? (controls, { isMobileViewport }) => (
          <ModalPortraitControls
            controls={controls}
            isMobileViewport={isMobileViewport}
            renderPreviewImage={(request) => <WikiModalPortraitPreviewImage request={request} />}
          />
        )
        : undefined,
      warmImages: (images) => prefetchWikiModalImageThumbnails(images, getImageRequest),
      fallback: null,
    };
  }, [document.kind, document.title, getImageRequest, imageGroups]);

  if (isOpeningCancelled) return null;

  return (
    <ModalEntryLayout
      ariaLabel={document.title}
      resetKey={document.id}
      onRequestClose={closeModal}
      dialogClassName="c-lore-modal"
      controlsClassName="c-character-modal__absolute-controls"
      closeButtonClassName="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
      closeIcon={<X aria-hidden="true" className="size-5" />}
      beforeContent={modalNavigationDepth > 0 ? (
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-icon-button c-character-modal__control-btn c-character-modal__back-btn`}
          aria-label={t('returnToPreviousItem')}
          onClick={goBackToPreviousModalTarget}
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
        </Button>
      ) : null}
      contentClassName="c-lore-modal__content c-scroll-region"
      summaryClassName="c-lore-modal__summary"
      controls={({ isMobileViewport }) => (isMobileViewport ? null : (
        <>
          {policy.showWikiLink ? <EmbedWikiLink href={canonicalPath} /> : null}
          <WorkshopFavoriteButton
            document={document}
            className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-character-modal__control-btn`}
          />
        </>
      ))}
      media={media}
      summary={({ canRevealContent, revealContent, isMobileViewport }) => (
        <>
          <header className="c-character-modal__header">
            <div className="c-character-modal__title-stack">
              <div className="c-character-modal__title-row c-lore-modal__title-row">
                <h2 className="c-lore-modal__title">{document.title}</h2>
                <div className="c-character-detail__meta-badges c-lore-modal__badges" aria-label={t('entryProperties')}>
                  <WorkshopSourceBadge />
                  <WorkshopEntryKindBadge document={document} />
                </div>
              </div>
            </div>
            {policy.showWikiLink || canRevealContent || (isMobileViewport && document.kind === 'character') ? (
              <span className="c-modal-entry__summary-actions">
                {policy.showWikiLink && isMobileViewport ? <EmbedWikiLink href={canonicalPath} /> : null}
                {isMobileViewport ? (
                  <WorkshopFavoriteButton
                    document={document}
                    className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-icon-button`}
                  />
                ) : null}
                {canRevealContent ? (
                  <button
                    type="button"
                    className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-modal-entry__expand-action c-icon-button`}
                    aria-label={t('expandEntryContent')}
                    title={t('expandEntryContent')}
                    onClick={revealContent}
                  >
                    <ArrowRight aria-hidden="true" />
                  </button>
                ) : null}
              </span>
            ) : null}
          </header>
          {document.summary ? <p className="c-workshop-dataset__modal-summary">{document.summary}</p> : null}
          <WorkshopEntryFacts document={document} className="c-lore-info-grid c-lore-modal__info-grid" />
        </>
      )}
    >
      <div className="c-lore-modal__separator" role="separator" aria-orientation="horizontal" />
      <WorkshopEntryBody document={document} />
      <WorkshopProvenance
        packageId={view.packageId}
        packageTitle={view.packageTitle}
        document={document}
        openInNewTab={surface === 'embed'}
      />
    </ModalEntryLayout>
  );
}
