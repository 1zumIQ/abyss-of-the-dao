'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@daoyuan/registry/messages';

import { useContext, useEffect, useId, useRef, useState } from 'react';

import { workshopEntryWikiKind } from '@daoyuan/domain/entry-content/facts';
import { EmbedFrameHost, type EmbedUnavailableReason } from '@daoyuan/modal/embed/ui/frame-host';
import { ModalFrameEnvelope, useModalSurface } from '@daoyuan/modal/frame';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import type { ConsumerEntryEmbedResolver } from '@daoyuan/registry/action-slots';
import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';

import { ConsumerRegistryActionsContext } from '../ConsumerRegistryActionsContext';

import { AssetsSection } from './AssetsSection';
import {
  useReleaseDocumentController,
} from './use-release-document-controller';
import { OpeningPresetsSection } from './OpeningPresetsSection';
import { EntriesSection } from './EntriesSection';
import { ReadmeSection } from './ReadmeSection';
import { StylesSection } from './StylesSection';

const resolveNoEntryEmbed: ConsumerEntryEmbedResolver = () => null;
function useNoEntryWikiEmbed(): ConsumerEntryEmbedResolver {
  return resolveNoEntryEmbed;
}

/** A Wiki embed that never answered, so nothing inside its frame reported why. */
class EntryEmbedUnavailableError extends Error {
  readonly _tag = 'EntryEmbedUnavailableError' as const;

  constructor(readonly reason: EmbedUnavailableReason, options?: ErrorOptions) {
    super('Entry embed did not become ready', options);
    this.name = 'EntryEmbedUnavailableError';
  }
}

type EmbeddedEntry = Readonly<{ entryId: string; label: string; path: string }>;

function PreviewProgress() {
  const t = useTranslations(registryMessages);
  return (
    <span className="c-pub-showcase__preview-loading" role="status" aria-label={t("loading_preview")}>
      <LoadingIcon />
    </span>
  );
}

function PreviewLoading({ onCancel }: Readonly<{ onCancel(): void }>) {
  useModalSurface(onCancel);
  return (
    <ModalFrameEnvelope onDismiss={onCancel}>
      <PreviewProgress />
    </ModalFrameEnvelope>
  );
}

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
    entryDetailOffsets,
    loadState,
    overview,
    pendingViews,
    readmeOffsets,
    readmePage,
    preview,
    styleDetailOffsets,
    viewFailure,
    entryPage,
    stylePage,
  } = controller;

  /**
   * Opens the Wiki's document of an added entry when it has one for this release, else Registry's own preview. A
   * change to an existing entry always opens Registry's preview of its target and patch.
   */
  const showEntry = (entryId: string): void => {
    const entry = entryPage?.items.find((item) => item.entryId === entryId);
    const path = entry !== undefined
      && entry.operation === 'add'
      && workshopEntryWikiKind(entry.kind) !== null
      && !unembeddable.has(entryId)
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
  const showUnembeddableEntry = (entryId: string, reason: EmbedUnavailableReason): void => {
    if (reason === 'ready-timeout') {
      reportWorkshopClientFailure(new EntryEmbedUnavailableError(reason), { subsystem: 'registry', operation: 'show_entry_embed' });
    }
    setUnembeddable((current) => new Set(current).add(entryId));
    setEmbeddedEntry(null);
    controller.showEntryDetail(entryId);
  };

  // Paging keeps the current dialog mounted until the next page is accepted.
  const cancelOpening = pendingViews.has('entry-detail') ? controller.hideEntryDetail
    : pendingViews.has('style-detail') ? controller.hideStyleDetail : null;

  const requestedRef = useRef(false);
  useEffect(() => {
    if (requestedRef.current) return;
    requestedRef.current = true;
    controller.load();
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
          <FailureDetails {...loadState.failure} line />
        </div>
      ) : null}

      {loadState.status === 'expired' ? (
        <p className="c-pub-note" role="status">
          {t("the_directory_snapshot_expired_refresh_the_page_to_continue")}</p>
      ) : null}

      {overview ? (
        <>
          {viewFailure ? (
            <div role="alert">
              <p className="c-pub-note">
                {t("this_section_is_temporarily_unavailable_other_content_can_still_be_vie")}</p>
              <FailureDetails {...viewFailure} line />
            </div>
          ) : null}

          {assetSlots.length > 0 ? (
            <AssetsSection
              images={assetSlots}
              onEnsure={() => controller.ensureAssetItems()}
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

          {entryPage && entryPage.totalCount > 0 ? (
            <EntriesSection
              page={entryPage}
              pendingDetail={pendingViews.has('entry-detail')}
              pendingPage={pendingViews.has('entries')}
              regionId={regionId}
              onDetailShow={showEntry}
              onPage={controller.showEntryPage}
            />
          ) : null}

          {stylePage && stylePage.totalCount > 0 ? (
            <StylesSection
              page={stylePage}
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
      {!preview && cancelOpening ? <PreviewLoading onCancel={cancelOpening} /> : null}
      {preview?.kind === 'entry-detail' ? (
        <preview.EntryModal
          detail={preview.projection}
          detailOffsetCount={entryDetailOffsets.length}
          entryLabel={entryPage?.items.find(
            (entry) => entry.entryId === preview.projection.entryId,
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
          loading={<PreviewProgress />}
          onClose={() => setEmbeddedEntry(null)}
          onUnavailable={(reason) => showUnembeddableEntry(embeddedEntry.entryId, reason)}
        />
      ) : null}

      {preview?.kind === 'style-detail' ? (
        <preview.StyleModal
          detail={preview.projection}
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
