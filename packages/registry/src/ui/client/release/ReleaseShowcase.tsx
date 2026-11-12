'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { useContext, useEffect, useId, useRef, useState } from 'react';

import { EmbedFrameHost } from '@daoyuan/modal/embed/ui/frame-host';
import type { ConsumerEntryEmbedResolver } from '@daoyuan/registry/action-slots';
import type { ConsumerReleaseEntryPageV1 } from '@daoyuan/registry/domain/release-document-presentation';
import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';

import { ConsumerRegistryActionsContext } from '../ConsumerRegistryActionsContext';

import { AssetsSection } from './AssetsSection';
import {
  useReleaseDocumentController,
} from './use-release-document-controller';
import { OpeningPresetsSection } from './OpeningPresetsSection';
import { EntriesSection } from './EntriesSection';
import { EntryModal } from './EntryModal';
import { ReadmeSection } from './ReadmeSection';
import { StyleModal } from './StyleModal';
import { StylesSection } from './StylesSection';

/** The entry kinds the Wiki documents, as characters and Lore. */
const WIKI_DOCUMENTED_ENTRY_KINDS: ReadonlySet<ConsumerReleaseEntryPageV1['items'][number]['kind']> = new Set([
  'character',
  'worldbook',
]);

const resolveNoEntryEmbed: ConsumerEntryEmbedResolver = () => null;
function useNoEntryWikiEmbed(): ConsumerEntryEmbedResolver {
  return resolveNoEntryEmbed;
}

type EmbeddedEntry = Readonly<{ entryId: string; label: string; path: string }>;

interface ReleaseShowcaseProps {
  packageId: string;
  packageName?: string;
  presetOnly?: boolean;
  version: string;
  /** Section anchor prefix for hero content chips; generate one internally when omitted. */
  regionId?: string;
}

/**
 * Load release content after mount and show assets, notes, entries, styles, then opening presets. Retry failures
 * in place; expired snapshots require refresh.
 */
export function ReleaseShowcase({
  packageId,
  packageName = packageId,
  presetOnly = false,
  regionId: regionIdProp,
  version,
}: ReleaseShowcaseProps) {
  const t = useTranslations(registryMessages);
  const generatedRegionId = `release-showcase-${useId().replaceAll(':', '')}`;
  const regionId = regionIdProp ?? generatedRegionId;
  const controller = useReleaseDocumentController(packageId, version);
  // Outside the consumer layout no app supplies Wiki embeds.
  const useEntryWikiEmbed = useContext(ConsumerRegistryActionsContext)?.slots.useEntryWikiEmbed
    ?? useNoEntryWikiEmbed;
  const resolveEntryEmbed = useEntryWikiEmbed(packageId, version);
  const [embeddedEntry, setEmbeddedEntry] = useState<EmbeddedEntry | null>(null);
  // Entries whose embed reported it cannot show them keep Registry's preview.
  const [unembeddable, setUnembeddable] = useState<ReadonlySet<string>>(() => new Set());
  const {
    assetSlots,
    entryDetail,
    entryDetailOffsets,
    loadState,
    overview,
    pendingViews,
    readmeOffsets,
    readmePage,
    styleDetail,
    styleDetailOffsets,
    viewError,
    visibleEntryPage,
    visibleStylePage,
  } = controller;

  /** Opens the Wiki's document of an entry when it has one for this release, else Registry's own preview. */
  const showEntry = (entryId: string): void => {
    const entry = visibleEntryPage?.items.find((item) => item.entryId === entryId);
    const path = entry !== undefined && WIKI_DOCUMENTED_ENTRY_KINDS.has(entry.kind) && !unembeddable.has(entryId)
      ? resolveEntryEmbed(entryId)
      : null;
    if (entry === undefined || path === null) {
      controller.showEntryDetail(entryId);
      return;
    }
    controller.hideEntryDetail();
    controller.hideStyleDetail();
    setEmbeddedEntry({ entryId, label: entry.label, path });
  };
  const showUnembeddableEntry = (entryId: string): void => {
    setUnembeddable((current) => new Set(current).add(entryId));
    setEmbeddedEntry(null);
    controller.showEntryDetail(entryId);
  };

  const requestedRef = useRef(false);
  useEffect(() => {
    if (requestedRef.current) return;
    requestedRef.current = true;
    void controller.load();
  });

  return (
    <div className="c-pub-showcase">
      {loadState.status === 'loading' || loadState.status === 'idle' ? (
        <div className="c-pub-showcase__loading" role="status" aria-label={t("loading_release_content")}>
          <span className="c-skeleton c-pub-showcase__loading-line" />
          <span className="c-skeleton c-pub-showcase__loading-line" />
          <span className="c-skeleton c-pub-showcase__loading-line c-pub-showcase__loading-line--short" />
        </div>
      ) : null}

      {loadState.status === 'error' ? (
        <div role="alert">
          <p className="c-pub-note">
            {t("release_content_temporarily_unavailable")}{' '}
            <RefreshActionButton
              label={t("read_again")}
              onClick={controller.load}
              size="icon-sm"
              variant="ghost"
            />
          </p>
        </div>
      ) : null}

      {loadState.status === 'expired' ? (
        <p className="c-pub-note" role="status">
          {t("the_directory_snapshot_expired_refresh_the_page_to_continue")}</p>
      ) : null}

      {overview ? (
        <>
          {viewError ? (
            <p className="c-pub-note" role="alert">
              {t("this_section_is_temporarily_unavailable_other_content_can_still_be_vie")}</p>
          ) : null}

          {assetSlots.length > 0 ? (
            <AssetsSection
              images={assetSlots}
              onEnsure={() => void controller.ensureAssetItems()}
              regionId={regionId}
            />
          ) : null}

          {overview.readme.preview !== null ? (
            <ReadmeSection
              readme={overview.readme}
              regionId={regionId}
              page={readmePage}
              pending={pendingViews.has('readme')}
              visitedOffsetCount={readmeOffsets.length}
              onContinue={controller.showReadmeContinuation}
              onPrevious={controller.showPreviousReadme}
              onNext={controller.showNextReadme}
            />
          ) : null}

          {visibleEntryPage && visibleEntryPage.totalCount > 0 ? (
            <EntriesSection
              page={visibleEntryPage}
              pendingDetail={pendingViews.has('entry-detail')}
              pendingPage={pendingViews.has('entries')}
              regionId={regionId}
              onDetailShow={showEntry}
              onPage={controller.showEntryPage}
            />
          ) : null}

          {visibleStylePage && visibleStylePage.totalCount > 0 ? (
            <StylesSection
              page={visibleStylePage}
              pendingDetail={pendingViews.has('style-detail')}
              pendingPage={pendingViews.has('styles')}
              regionId={regionId}
              onDetailShow={controller.showStyleDetail}
              onPage={controller.showStylePage}
            />
          ) : null}
        </>
      ) : null}

      {overview?.openingPresets?.length ? (
        <OpeningPresetsSection
          presets={overview.openingPresets}
          packageName={packageName}
          presetOnly={presetOnly}
          pending={pendingViews.has('entry-detail')}
          regionId={regionId}
          onDetailShow={(entryId) => controller.showEntryDetail(entryId, 0, 'opening-presets')}
        />
      ) : null}

      {/* Mount preview dialogs at the showcase root. Transformed sections would become containing blocks for their fixed descendants. */}
      {entryDetail ? (
        <EntryModal
          detail={entryDetail}
          detailOffsetCount={entryDetailOffsets.length}
          entryLabel={visibleEntryPage?.items.find(
            (entry) => entry.entryId === entryDetail.entryId,
          )?.label}
          pending={pendingViews.has('entry-detail')}
          onClose={controller.hideEntryDetail}
          onPrevious={controller.showPreviousEntryDetail}
          onNext={controller.showNextEntryDetail}
        />
      ) : null}

      {embeddedEntry ? (
        <EmbedFrameHost
          key={embeddedEntry.entryId}
          src={embeddedEntry.path}
          title={embeddedEntry.label}
          onClose={() => setEmbeddedEntry(null)}
          onUnavailable={() => showUnembeddableEntry(embeddedEntry.entryId)}
        />
      ) : null}

      {styleDetail ? (
        <StyleModal
          detail={styleDetail}
          detailOffsetCount={styleDetailOffsets.length}
          pending={pendingViews.has('style-detail')}
          onClose={controller.hideStyleDetail}
          onPrevious={controller.showPreviousStyleDetail}
          onNext={controller.showNextStyleDetail}
        />
      ) : null}
    </div>
  );
}
