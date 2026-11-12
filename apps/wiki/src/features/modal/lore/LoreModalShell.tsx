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
import type { CatalogTermLink, CharacterTermLinkSource, LoreTermLinkSource } from '@daoyuan/content/terms/domain';
import { workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { WorkshopInfoButton } from '@/shared/workshop/WorkshopInfoButton';
import { WorkshopReleaseSelect } from '@/shared/workshop/WorkshopReleaseSelect';
import { useWorkshopEntryRelease, type WorkshopReleaseChoice } from '@/shared/workshop/useWorkshopEntryRelease';
import type { WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import { LoreEntryFacts } from '@/features/lore/LoreEntryFacts';
import {
  loreEntrySourcePath,
  loreEntryTermLinks,
  loreEntryView,
  useLoreSourceLabel,
  type LoreEntrySource,
} from '@/features/lore/lore-source';
import {
  useModalRouteSession,
  type UseModalRouteSessionInput,
} from '@/features/modal/navigation/useModalRouteSession';
import { MarkdownSection } from '@/shared/terms/MarkdownSection';
import { MODAL_FRAME_ACTION_CLASS_NAME } from '@daoyuan/modal/frame';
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

const EMPTY_LORE_ENTRIES: readonly LoreTermLinkSource[] = [];
const EMPTY_CHARACTER_LINKS: readonly CharacterTermLinkSource[] = [];

/** Where the Modal closes to without history: its version's gallery, or the Workshop Lore list. */
const NO_NAMES: readonly string[] = [];

function loreEntryCloseTarget(
  source: LoreEntrySource,
): Pick<UseModalRouteSessionInput, 'version' | 'closeFallbackPath'> {
  return source.kind === 'builtin'
    ? { version: source.version }
    : { closeFallbackPath: workshopListPath('lore') as import('next').Route };
}

export function LoreModalShell(props: LoreModalShellProps) {
  return props.source.kind === 'workshop'
    ? <WorkshopLoreModalShell {...props} workshop={props.source.workshop} />
    : <LoreModalShellContent {...props} />;
}

/** The shell over the release of a Workshop Lore entry that its release switch shows. */
function WorkshopLoreModalShell({
  workshop,
  ...props
}: LoreModalShellProps & { workshop: WorkshopEntryView<'lore'> }) {
  const { view, release } = useWorkshopEntryRelease(workshop);
  const source = useMemo<LoreEntrySource>(() => ({ kind: 'workshop', workshop: view }), [view]);
  return <LoreModalShellContent {...props} source={source} workshopRelease={release} />;
}

function LoreModalShellContent({
  source,
  loreEntries = EMPTY_LORE_ENTRIES,
  characterLinks = EMPTY_CHARACTER_LINKS,
  surface,
  routeAdapter: routeAdapterOverride,
  workshopRelease,
}: LoreModalShellProps & {
  /** The release switch of a Workshop entry, which stands for its source badge. */
  workshopRelease?: WorkshopReleaseChoice | null;
}) {
  const { locale } = useLocale();
  const { getImageRequest } = useImageAdapter();
  const sourceLabel = useLoreSourceLabel(source);
  const entry = useMemo(() => loreEntryView(source), [source]);
  const excludeLoreTerms = useMemo(() => [entry.title, ...entry.keys], [entry.keys, entry.title]);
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
  const termLinks = useMemo(
    () => loreEntryTermLinks(source, { characters: characterLinks, lore: loreEntries }),
    [characterLinks, loreEntries, source],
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

  const workshopInfo = source.kind === 'workshop' ? (
    <WorkshopInfoButton
      entry={source.workshop}
      openLinksInNewTab={surfacePolicy.opensPageLinksInNewTab}
      className={`${MODAL_FRAME_ACTION_CLASS_NAME} c-character-modal__control-btn`}
    />
  ) : null;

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
      controls={({ isMobileViewport }) => (isMobileViewport ? null : (
        <>
          {surfacePolicy.showWikiLink ? <EmbedWikiLink href={canonicalPath} /> : null}
          {workshopInfo}
        </>
      ))}
      media={media}
      summary={({ canRevealContent, revealContent, isMobileViewport }) => (
        <>
          <ModalEntryHeader
            title={<SearchHighlightedText text={entry.title} />}
            badges={(
              <>
                {workshopRelease ? (
                  <WorkshopReleaseSelect
                    release={workshopRelease}
                    className="c-character-modal__version-tag"
                    staticClassName="c-character-modal__version-tag--static"
                  />
                ) : <Badge variant="secondary">{sourceLabel}</Badge>}
                <Badge variant="outline">
                  <SearchHighlightedText text={entry.category} />
                </Badge>
              </>
            )}
            actions={surfacePolicy.showWikiLink || canRevealContent || (workshopInfo && isMobileViewport) ? (
              <>
                {surfacePolicy.showWikiLink && isMobileViewport ? (
                  <EmbedWikiLink href={canonicalPath} />
                ) : null}
                {isMobileViewport ? workshopInfo : null}
                {canRevealContent ? <ModalEntryExpandButton onClick={revealContent} /> : null}
              </>
            ) : null}
          />
          <LoreEntryFacts
            source={source}
            className="c-info-grid c-lore-info-grid c-lore-modal__info-grid"
          />
        </>
      )}
    >
      <div className="c-lore-modal__separator" role="separator" aria-orientation="horizontal" />
      <MarkdownSection
        value={entry.body}
        characterNames={NO_NAMES}
        excludeNames={NO_NAMES}
        characterLinks={termLinks.characters}
        loreLinks={termLinks.lore}
        excludeLoreTerms={excludeLoreTerms}
        onNavigateCharacterLink={navigateToModalLink}
        onNavigateLoreLink={navigateToModalLink}
        onIntentPrefetchCharacterLink={prefetchModalLink}
        onIntentPrefetchLoreLink={prefetchModalLink}
      />
    </ModalEntryLayout>
  );
}
