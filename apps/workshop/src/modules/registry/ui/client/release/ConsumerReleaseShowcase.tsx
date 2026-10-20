'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { registryMessages } from '@/modules/registry/ui/messages';

import { useEffect, useId, useRef } from 'react';

import { RefreshActionButton } from '@/modules/shell/ui/RefreshActionButton';

import { ConsumerReleaseAssetsSection } from './ConsumerReleaseAssetsSection';
import {
  useConsumerReleaseDocumentController,
} from './ConsumerReleaseDocumentController';
import { ConsumerReleaseOpeningPresetsSection } from './ConsumerReleaseOpeningPresetsSection';
import { ConsumerReleaseEntriesSection } from './ConsumerReleaseEntriesSection';
import { ConsumerReleaseEntryModal } from './ConsumerReleaseEntryModal';
import { ConsumerReleaseReadmeSection } from './ConsumerReleaseReadmeSection';
import { ConsumerReleaseStyleModal } from './ConsumerReleaseStyleModal';
import { ConsumerReleaseStylesSection } from './ConsumerReleaseStylesSection';

export interface ConsumerReleaseShowcaseProps {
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
export function ConsumerReleaseShowcase({
  packageId,
  packageName = packageId,
  presetOnly = false,
  regionId: regionIdProp,
  version,
}: ConsumerReleaseShowcaseProps) {
  const t = useTranslations(registryMessages);
  const generatedRegionId = `release-showcase-${useId().replaceAll(':', '')}`;
  const regionId = regionIdProp ?? generatedRegionId;
  const controller = useConsumerReleaseDocumentController(packageId, version);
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
            <ConsumerReleaseAssetsSection
              images={assetSlots}
              onEnsure={() => void controller.ensureAssetItems()}
              regionId={regionId}
            />
          ) : null}

          {overview.readme.preview !== null ? (
            <ConsumerReleaseReadmeSection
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
            <ConsumerReleaseEntriesSection
              page={visibleEntryPage}
              pendingDetail={pendingViews.has('entry-detail')}
              pendingPage={pendingViews.has('entries')}
              regionId={regionId}
              onDetailShow={controller.showEntryDetail}
              onPage={controller.showEntryPage}
            />
          ) : null}

          {visibleStylePage && visibleStylePage.totalCount > 0 ? (
            <ConsumerReleaseStylesSection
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
        <ConsumerReleaseOpeningPresetsSection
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
        <ConsumerReleaseEntryModal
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

      {styleDetail ? (
        <ConsumerReleaseStyleModal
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
