'use client';
import { messages } from '../messages';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';

import { Button } from '@daoyuan/ui/button';
import { ArrowLeft, ArrowRight, X } from 'lucide-react';
import { Badge } from '@daoyuan/ui/badge';
import { type ReactNode, useCallback, useMemo } from 'react';
import {
  ModalEntryLayout,
  type ModalEntryMedia,
} from '@daoyuan/content/modal/entry';
import { MODAL_FRAME_ACTION_CLASS_NAME } from '@daoyuan/content/modal/frame';
import {
  ModalPortraitControls,
  projectDefaultModalImageGroups,
} from '@daoyuan/content/modal/portrait-controls';
import type { ManagedImage } from '@daoyuan/content/images';
import { VERSION_LABELS, type VersionKey } from '@daoyuan/content/versioning';
import type { LoreRecord } from '@daoyuan/content/lore/domain';
import { loreEntryPath } from '@daoyuan/content/lore/routes';
import { buildCharacterTermLinks, buildLoreTermLinks, type CatalogTermLink, type CharacterTermLinkSource, type LoreTermLinkSource } from '@daoyuan/content/terms/domain';
import { useModalRouteSession } from '@daoyuan/catalog-modal/client';
import { MarkdownSection } from '@daoyuan/wiki-ui/terms';
import { EmbedWikiLink } from '../ui/EmbedWikiLink';
import { resolveModalSurface, type ModalSurfaceName } from '../ui/modal-surface';
import type { ModalSurfaceRouteAdapter } from '@daoyuan/catalog-modal/contracts';
import { SearchHighlightedText } from '@daoyuan/wiki-ui/search/SearchHighlight';
import {
  prefetchWikiModalImageThumbnails,
  WikiModalMediaImage,
  WikiModalPortraitPreviewImage,
} from '../ui/WikiModalImage';
import { useImageAdapter } from '@daoyuan/ui/image/client';

type LoreModalShellProps = {
  version: VersionKey;
  entry: LoreRecord;
  loreEntries: readonly LoreTermLinkSource[];
  characterLinks: readonly CharacterTermLinkSource[];
  surface: ModalSurfaceName;
  routeAdapter?: ModalSurfaceRouteAdapter;
};

function LoreInfoGrid({ entry }: { entry: LoreRecord }) {
  const t = useTranslations(messages);
  return (
    <dl className="c-info-grid c-lore-info-grid c-lore-modal__info-grid">
      <div>
        <dt>{t('entryId')}</dt>
        <dd>#{entry.id}</dd>
      </div>
      <div className="c-info-grid__alias">
        <dt>{t('keywords')}</dt>
        <dd>
          <SearchHighlightedText text={entry.keys.length ? entry.keys.join('、') : t('noInformation')} />
        </dd>
      </div>
    </dl>
  );
}

function LoreModalBackButton({
  children,
  onClick,
}: {
  children: ReactNode;
  onClick: () => void;
}) {
  const t = useTranslations(messages);
  return (
    <Button
      type="button"
      variant="ghost"
      size="icon"
      className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-icon-button c-character-modal__control-btn c-character-modal__back-btn`}
      aria-label={t('returnToPreviousItem')}
      onClick={onClick}
    >
      {children}
    </Button>
  );
}

export function LoreModalShell({
  version,
  entry,
  loreEntries,
  characterLinks,
  surface,
  routeAdapter: routeAdapterOverride,
}: LoreModalShellProps) {
  const { locale } = useLocale();
  const { getImageRequest } = useImageAdapter();
  const t = useTranslations(messages);
  const canonicalPath = loreEntryPath(version, entry) as import('next').Route;
  const modalSurface = useMemo(() => resolveModalSurface(surface), [surface]);
  const { routeAdapter: surfaceRouteAdapter, policy: surfacePolicy } = modalSurface;
  const routeAdapter = routeAdapterOverride ?? surfaceRouteAdapter;
  const {
    modalNavigationDepth,
    isOpeningCancelled,
    prefetchLinkedModalRoute,
    pushLinkedModalRoute,
    closeModal,
    goBackToPreviousModalTarget,
  } = useModalRouteSession({
    version,
    canonicalPath,
    routeAdapter,
  });
  const loreLinks = useMemo(() => buildLoreTermLinks(version, loreEntries), [loreEntries, version]);
  const characterModalLinks = useMemo(
    () => buildCharacterTermLinks(version, characterLinks),
    [characterLinks, version],
  );
  const imageGroups = useMemo(
    () => projectDefaultModalImageGroups(entry.images, locale),
    [entry.images, locale],
  );
  const media = useMemo<ModalEntryMedia<ManagedImage> | undefined>(() => {
    const imageGroup = imageGroups[0];
    if (!imageGroup) return undefined;

    return {
      label: entry.title,
      placement: 'top',
      groups: imageGroups,
      renderImage: (request) => <WikiModalMediaImage request={request} />,
      renderControls: imageGroup.images.length > 1
        ? (controls, { isMobileViewport }) => (
            <ModalPortraitControls
              controls={controls}
              isMobileViewport={isMobileViewport}
              renderPreviewImage={(request) => (
                <WikiModalPortraitPreviewImage request={request} />
              )}
            />
          )
        : undefined,
      warmImages: (images) => prefetchWikiModalImageThumbnails(images, getImageRequest),
      fallback: null,
    };
  }, [entry.title, getImageRequest, imageGroups]);

  const navigateToModalLink = useCallback((link: CatalogTermLink) => {
    if (link.href === canonicalPath) return;
    pushLinkedModalRoute(link.href);
  }, [canonicalPath, pushLinkedModalRoute]);

  const prefetchModalLink = useCallback((link: CatalogTermLink) => {
    if (link.href === canonicalPath) return;
    prefetchLinkedModalRoute(link.href);
  }, [canonicalPath, prefetchLinkedModalRoute]);

  if (isOpeningCancelled) return null;

  return (
    <ModalEntryLayout
      ariaLabel={entry.title}
      resetKey={`${version}:${entry.id}`}
      onRequestClose={closeModal}
      dialogClassName="c-lore-modal"
      controlsClassName="c-character-modal__absolute-controls"
      closeButtonClassName="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
      closeIcon={<X aria-hidden="true" className="size-5" />}
      beforeContent={modalNavigationDepth > 0 ? (
        <LoreModalBackButton onClick={goBackToPreviousModalTarget}>
          <ArrowLeft aria-hidden="true" className="size-5" />
        </LoreModalBackButton>
      ) : null}
      contentClassName="c-lore-modal__content c-scroll-region"
      summaryClassName="c-lore-modal__summary"
      controls={({ isMobileViewport }) => (!isMobileViewport && surfacePolicy.showWikiLink ? (
        <EmbedWikiLink href={canonicalPath} />
      ) : null)}
      media={media}
      summary={({ canRevealContent, revealContent, isMobileViewport }) => (
        <>
          <header className="c-character-modal__header">
            <div className="c-character-modal__title-stack">
              <div className="c-character-modal__title-row c-lore-modal__title-row">
                <h2 className="c-lore-modal__title">
                  <SearchHighlightedText text={entry.title} />
                </h2>
                <div className="c-character-detail__meta-badges c-lore-modal__badges" aria-label={t('entryProperties')}>
                  <Badge variant="secondary">{VERSION_LABELS[version]}</Badge>
                  <Badge variant="outline">
                    <SearchHighlightedText text={entry.category} />
                  </Badge>
                </div>
              </div>
            </div>
            {surfacePolicy.showWikiLink || canRevealContent ? (
              <span className="c-modal-entry__summary-actions">
                {surfacePolicy.showWikiLink && isMobileViewport ? (
                  <EmbedWikiLink href={canonicalPath} />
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
          <LoreInfoGrid entry={entry} />
        </>
      )}
    >
      <div className="c-lore-modal__separator" role="separator" aria-orientation="horizontal" />
      <MarkdownSection
        value={entry.rawText}
        characterNames={[]}
        excludeNames={[]}
        characterLinks={characterModalLinks}
        loreLinks={loreLinks}
        excludeLoreTerms={[entry.title, ...entry.keys]}
        onNavigateCharacterLink={navigateToModalLink}
        onNavigateLoreLink={navigateToModalLink}
        onIntentPrefetchCharacterLink={prefetchModalLink}
        onIntentPrefetchLoreLink={prefetchModalLink}
      />
    </ModalEntryLayout>
  );
}
