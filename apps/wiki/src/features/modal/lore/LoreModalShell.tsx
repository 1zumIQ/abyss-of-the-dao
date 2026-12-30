'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';

import { ArrowLeft } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';
import { MODAL_FRAME_ACTION_CLASS_NAME } from '@daoyuan/modal/frame';
import { ModalLoreLayout, MODAL_LORE_CONTROL_CLASS_NAME } from '@daoyuan/modal/lore';
import { ModalMedia } from '@daoyuan/modal/media';
import {
  ModalPortraitControls,
  projectDefaultModalImageGroups,
} from '@daoyuan/modal/portrait-controls';
import {
  loreTerms,
  type CatalogTermLink,
  type CharacterTermLinkSource,
  type LoreTermLinkSource,
} from '@daoyuan/content/terms/domain';
import { workshopListPath } from '@daoyuan/content/wiki-dataset/routes';
import { useSharingClient } from '@daoyuan/sharing/client';
import { SharedFragmentHighlight, SharedMessage, ShareButton } from '@daoyuan/sharing/ui';
import { WorkshopInfoButton } from '@/shared/workshop/WorkshopInfoButton';
import { WorkshopReleaseSelect } from '@/shared/workshop/WorkshopReleaseSelect';
import { showsNewestRelease, useWorkshopEntryRelease, type WorkshopReleaseChoice } from '@/shared/workshop/useWorkshopEntryRelease';
import { workshopEntryShare, type WorkshopEntryView } from '@/shared/workshop/workshop-entry';
import { LoreKeywordSet } from '@/features/lore/LoreKeywordSet';
import {
  loreEntrySourcePath,
  loreEntryTermLinks,
  loreEntryView,
  useLoreSourceLabel,
  type LoreEntrySource,
} from '@/features/lore/lore-source';
import { useModalInteractionSelector, type ModalInteractionState } from '@/features/modal/navigation/ModalInteractionProvider';
import {
  useModalRouteSession,
  type UseModalRouteSessionInput,
} from '@/features/modal/navigation/useModalRouteSession';
import { MarkdownSection } from '@/shared/terms/MarkdownSection';
import { ActionDrawer } from '../ActionDrawer';
import { EmbedWikiLink } from '../EmbedWikiLink';
import { messages as modalMessages } from '../messages';
import { resolveModalSurface, type ModalSurfaceName } from '../modal-surface';
import { SearchHighlightedText } from '@/shared/search/SearchHighlight';
import { prefetchWikiModalImageThumbnails, WikiModalMediaImage, WikiModalPortraitPreviewImage } from '../WikiModalImage';
import { useImageAdapter } from '@daoyuan/ui/image/client';
import { messages } from './messages';

type LoreModalShellProps = {
  source: LoreEntrySource;
  /** A builtin entry's version: the entries and characters its body links. */
  loreEntries?: readonly LoreTermLinkSource[];
  characterLinks?: readonly CharacterTermLinkSource[];
  surface: ModalSurfaceName;
};

const EMPTY_LORE_ENTRIES: readonly LoreTermLinkSource[] = [];
const EMPTY_CHARACTER_LINKS: readonly CharacterTermLinkSource[] = [];

/** Where the Modal closes to without history: its version's gallery, or the Workshop Lore list. */
const NO_NAMES: readonly string[] = [];
const selectShareLanding = (state: ModalInteractionState) => state.shareLanding;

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
  workshopRelease,
}: LoreModalShellProps & {
  /** The release switch of a Workshop entry, which stands for its source badge. */
  workshopRelease?: WorkshopReleaseChoice | null;
}) {
  const { locale } = useLocale();
  const t = useTranslations(messages);
  const tModal = useTranslations(modalMessages);
  const { getImageRequest } = useImageAdapter();
  const sourceLabel = useLoreSourceLabel(source);
  const entry = useMemo(() => loreEntryView(source), [source]);
  const excludeLoreTerms = useMemo(() => loreTerms(entry), [entry]);
  const [selection, setSelectedFragment] = useState<string | null>(null);
  const [isShareOpen, setIsShareOpen] = useState(false);
  const [isActionDrawerOpen, setIsActionDrawerOpen] = useState(false);
  const shareLanding = useModalInteractionSelector(selectShareLanding);
  // The Wiki shares Workshop Lore only, from the release its address opens.
  const sharedEntry = source.kind === 'workshop' && showsNewestRelease(workshopRelease) ? source.workshop : null;
  const { writesWorkshopShares } = useSharingClient(sharedEntry !== null);
  const selectedFragment = writesWorkshopShares ? selection : null;
  const activeShareLanding = shareLanding?.kind === 'wiki-entry' && shareLanding.entryId === sharedEntry?.document.id
    ? shareLanding
    : undefined;
  const canonicalPath = loreEntrySourcePath(source) as import('next').Route;
  const modalSurface = useMemo(() => resolveModalSurface(surface), [surface]);
  const { routeAdapter, policy: surfacePolicy } = modalSurface;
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
  const hasArtwork = imageGroups.some((group) => group.images.length > 0);

  const navigateToModalLink = useCallback((link: CatalogTermLink) => {
    if (link.href === canonicalPath) return;
    pushLinkedModalRoute(link.href);
  }, [canonicalPath, pushLinkedModalRoute]);

  const prefetchModalLink = useCallback((link: CatalogTermLink) => {
    if (link.href === canonicalPath) return;
    prefetchLinkedModalRoute(link.href);
  }, [canonicalPath, prefetchLinkedModalRoute]);

  if (isOpeningCancelled) return null;

  const furtherActions = [
    ...(surfacePolicy.showWikiLink
      ? [<EmbedWikiLink key="wiki" href={canonicalPath} className={MODAL_LORE_CONTROL_CLASS_NAME} />]
      : []),
    ...(sharedEntry ? [(
      <ShareButton
        key="share"
        {...workshopEntryShare(sharedEntry, selectedFragment ?? undefined)}
        triggerLabel={selectedFragment === null ? undefined : tModal('shareSelectedLore')}
        dialogTitle={selectedFragment === null ? undefined : tModal('shareCharacterLore', { p0: entry.title })}
        triggerClassName={`${MODAL_FRAME_ACTION_CLASS_NAME} ${MODAL_LORE_CONTROL_CLASS_NAME}${selectedFragment === null ? '' : ' is-share-fragment-active'}`}
        preserveSelection={selectedFragment !== null}
        onOpenChange={(open) => {
          setIsShareOpen(open);
          if (open) setIsActionDrawerOpen(false);
        }}
      />
    )] : []),
  ];
  const infoAction = source.kind === 'workshop' ? (
    <WorkshopInfoButton
      entry={source.workshop}
      openLinksInNewTab={surfacePolicy.opensPageLinksInNewTab}
      className={`${MODAL_FRAME_ACTION_CLASS_NAME} ${MODAL_LORE_CONTROL_CLASS_NAME}`}
    />
  ) : null;
  const phoneActions = (
    <ActionDrawer
      actions={furtherActions}
      triggerClassName={`${MODAL_FRAME_ACTION_CLASS_NAME} ${MODAL_LORE_CONTROL_CLASS_NAME}`}
      open={isActionDrawerOpen}
      onOpenChange={setIsActionDrawerOpen}
    />
  );
  const artworkFallback = (
    <div className="c-lore__media-fallback" role="img" aria-label={t('entryArtwork', { title: entry.title })}>
      {entry.title}
    </div>
  );

  return (
    <ModalLoreLayout
      ariaLabel={entry.title}
      resetKey={entry.stateKey}
      onRequestClose={closeModal}
      title={<SearchHighlightedText text={entry.title} />}
      badges={(
        <>
          {workshopRelease ? (
            <WorkshopReleaseSelect
              release={workshopRelease}
              className="c-lore__badge c-lore__badge--version c-character-modal__version-tag"
              staticClassName="c-character-modal__version-tag--static"
            />
          ) : <span className="c-lore__badge c-lore__badge--version">{sourceLabel}</span>}
          <span className="c-lore__badge"><SearchHighlightedText text={entry.category} /></span>
        </>
      )}
      leadingControl={modalNavigationDepth > 0 ? (
        <button
          type="button"
          className={MODAL_LORE_CONTROL_CLASS_NAME}
          aria-label={tModal('returnToPreviousItem')}
          title={tModal('returnToPreviousItem')}
          onClick={goBackToPreviousModalTarget}
        >
          <ArrowLeft aria-hidden="true" className="size-5" />
        </button>
      ) : undefined}
      actions={({ isMobileViewport }) => (
        isMobileViewport ? <>{infoAction}{phoneActions}</> : <>{furtherActions}{infoAction}</>
      )}
      media={hasArtwork ? ({ isMobileViewport }) => (
        <ModalMedia
          label={entry.title}
          groups={imageGroups}
          renderImage={(request) => <WikiModalMediaImage request={request} />}
          renderControls={imageGroups[0] && imageGroups[0].images.length > 1
            ? (controls) => (
                <ModalPortraitControls
                  controls={controls}
                  isMobileViewport={isMobileViewport}
                  renderPreviewImage={(request) => (
                    <WikiModalPortraitPreviewImage request={request} />
                  )}
                />
              )
            : undefined}
          warmImages={(images) => prefetchWikiModalImageThumbnails(images, getImageRequest)}
          fallback={artworkFallback}
        />
      ) : undefined}
      keywords={entry.keys.length ? <LoreKeywordSet keys={entry.keys} title={entry.title} variant="modal" /> : undefined}
    >
      <SharedMessage share={activeShareLanding} />
      <MarkdownSection
        sourceKind={source.kind}
        value={entry.body}
        excludeNames={NO_NAMES}
        characterLinks={termLinks.characters}
        loreLinks={termLinks.lore}
        excludeLoreTerms={excludeLoreTerms}
        onNavigateCharacterLink={navigateToModalLink}
        onNavigateLoreLink={navigateToModalLink}
        onIntentPrefetchCharacterLink={prefetchModalLink}
        onIntentPrefetchLoreLink={prefetchModalLink}
        onFragmentSelectionChange={sharedEntry && writesWorkshopShares ? setSelectedFragment : undefined}
        isFragmentShareOpen={isShareOpen}
        sharedFragment={activeShareLanding?.fragment}
        sharedMessage={activeShareLanding?.message}
        SharedFragmentHighlightComponent={SharedFragmentHighlight}
      />
    </ModalLoreLayout>
  );
}
