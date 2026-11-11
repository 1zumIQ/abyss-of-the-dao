'use client';
import { useLocale } from '@daoyuan/i18n/react';

import { X } from 'lucide-react';
import { Badge } from '@daoyuan/ui/badge';
import { useCallback, useMemo } from 'react';
import {
  ModalEntryLayout,
  type ModalEntryMedia,
} from '@daoyuan/modal/entry';
import {
  ModalPortraitControls,
  projectDefaultModalImageGroups,
} from '@daoyuan/modal/portrait-controls';
import type { ManagedImage } from '@daoyuan/content/images';
import { buildCharacterTermLinks, buildLoreTermLinks, type CatalogTermLink, type CharacterTermLinkSource, type LoreTermLinkSource } from '@daoyuan/content/terms/domain';
import { workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { LoreEntryFacts } from '@/features/lore/LoreEntryFacts';
import {
  loreEntrySourcePath,
  loreEntryView,
  useLoreSourceLabel,
  type LoreEntrySource,
} from '@/features/lore/lore-source';
import {
  useModalRouteSession,
  type UseModalRouteSessionInput,
} from '@/features/modal/navigation/useModalRouteSession';
import { MarkdownSection, type MarkdownTermLink } from '@/shared/terms/MarkdownSection';
import { EmbedWikiLink } from '../EmbedWikiLink';
import { ModalEntryBackButton, ModalEntryExpandButton, ModalEntryHeader } from '../ModalEntryFrame';
import { resolveModalSurface, type ModalSurfaceName } from '../modal-surface';
import type { ModalSurfaceRouteAdapter } from '@/features/modal/navigation/route-types';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';
import { prefetchWikiModalImageThumbnails, WikiModalMediaImage, WikiModalPortraitPreviewImage } from '../WikiModalImage';
import { useImageAdapter } from '@daoyuan/ui/image/client';

type LoreModalShellProps = {
  source: LoreEntrySource;
  /** A builtin entry's version: the entries and characters its body links. */
  loreEntries?: readonly LoreTermLinkSource[];
  characterLinks?: readonly CharacterTermLinkSource[];
  surface: ModalSurfaceName;
  routeAdapter?: ModalSurfaceRouteAdapter;
};

const NO_TERM_LINKS: readonly MarkdownTermLink[] = [];

/** Where the Modal closes to without history: its version's gallery, or the Workshop Lore list. */
function loreEntryCloseTarget(
  source: LoreEntrySource,
): Pick<UseModalRouteSessionInput, 'version' | 'closeFallbackPath'> {
  return source.kind === 'builtin'
    ? { version: source.version }
    : { closeFallbackPath: workshopListPath('lore') as import('next').Route };
}

export function LoreModalShell({
  source,
  loreEntries = [],
  characterLinks = [],
  surface,
  routeAdapter: routeAdapterOverride,
}: LoreModalShellProps) {
  const { locale } = useLocale();
  const { getImageRequest } = useImageAdapter();
  const sourceLabel = useLoreSourceLabel(source);
  const entry = useMemo(() => loreEntryView(source), [source]);
  // Term links belong to a builtin version's entries and characters.
  const version = source.kind === 'builtin' ? source.version : null;
  const canonicalPath = loreEntrySourcePath(source) as import('next').Route;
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
    ...loreEntryCloseTarget(source),
    canonicalPath,
    routeAdapter,
  });
  const loreLinks = useMemo(
    () => (version === null ? NO_TERM_LINKS : buildLoreTermLinks(version, loreEntries)),
    [loreEntries, version],
  );
  const characterModalLinks = useMemo(
    () => (version === null ? NO_TERM_LINKS : buildCharacterTermLinks(version, characterLinks)),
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
      resetKey={entry.stateKey}
      onRequestClose={closeModal}
      dialogClassName="c-lore-modal"
      controlsClassName="c-character-modal__absolute-controls"
      closeButtonClassName="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
      closeIcon={<X aria-hidden="true" className="size-5" />}
      beforeContent={modalNavigationDepth > 0 ? <ModalEntryBackButton onClick={goBackToPreviousModalTarget} /> : null}
      contentClassName="c-lore-modal__content c-scroll-region"
      summaryClassName="c-lore-modal__summary"
      controls={({ isMobileViewport }) => (!isMobileViewport && surfacePolicy.showWikiLink ? (
        <EmbedWikiLink href={canonicalPath} />
      ) : null)}
      media={media}
      summary={({ canRevealContent, revealContent, isMobileViewport }) => (
        <>
          <ModalEntryHeader
            title={<SearchHighlightedText text={entry.title} />}
            badges={(
              <>
                <Badge variant="secondary">{sourceLabel}</Badge>
                <Badge variant="outline">
                  <SearchHighlightedText text={entry.category} />
                </Badge>
              </>
            )}
            actions={surfacePolicy.showWikiLink || canRevealContent ? (
              <>
                {surfacePolicy.showWikiLink && isMobileViewport ? (
                  <EmbedWikiLink href={canonicalPath} />
                ) : null}
                {canRevealContent ? <ModalEntryExpandButton onClick={revealContent} /> : null}
              </>
            ) : null}
          />
          <LoreEntryFacts
            source={source}
            className="c-info-grid c-lore-info-grid c-lore-modal__info-grid"
            openLinksInNewTab={surfacePolicy.opensPageLinksInNewTab}
          />
        </>
      )}
    >
      <div className="c-lore-modal__separator" role="separator" aria-orientation="horizontal" />
      <MarkdownSection
        value={entry.body}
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
