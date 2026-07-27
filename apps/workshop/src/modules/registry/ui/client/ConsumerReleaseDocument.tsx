'use client';

import { useId } from 'react';

import { ConsumerReleaseAssetsSection } from './ConsumerReleaseAssetsSection';
import {
  useConsumerReleaseDocumentController,
} from './ConsumerReleaseDocumentController';
import { ConsumerReleaseEntriesSection } from './ConsumerReleaseEntriesSection';
import { ConsumerReleaseReadmeSection } from './ConsumerReleaseReadmeSection';
import { ConsumerReleaseStylesSection } from './ConsumerReleaseStylesSection';

export function ConsumerReleaseDocument({
  packageId,
  version,
}: Readonly<{
  packageId: string;
  version: string;
}>) {
  const regionId = `release-content-${useId().replaceAll(':', '')}`;
  const controller = useConsumerReleaseDocumentController(packageId, version);
  const {
    entryDetail,
    entryDetailOffsets,
    expanded,
    loadState,
    open,
    overview,
    pendingViews,
    readmeOffsets,
    readmePage,
    styleDetail,
    styleDetailOffsets,
    viewError,
    visibleAssetPage,
    visibleEntryPage,
    visibleStylePage,
  } = controller;

  return (
    <section className="c-panel c-pub-content" aria-labelledby={`${regionId}-title`}>
      <div className="c-panel__head c-pub-content__head">
        <div>
          <h2 className="c-panel__title" id={`${regionId}-title`}>版本内容</h2>
        </div>
        <button
          className="c-button c-button--outline c-button--sm"
          type="button"
          aria-controls={regionId}
          aria-expanded={expanded}
          disabled={
            loadState.status === 'loading'
            || loadState.status === 'expired'
          }
          onClick={() => void open()}
        >
          {loadState.status === 'loading'
            ? '正在读取…'
            : loadState.status === 'expired'
              ? '内容已过期'
              : expanded && loadState.status === 'ready'
                ? '收起内容'
                : loadState.status === 'error'
                  ? '重新读取'
                  : '查看完整内容'}
        </button>
      </div>

      {loadState.status === 'error' ? (
        <div className="c-panel__body" role="alert">
          <p className="c-pub-note">
            暂时无法读取完整内容，请重试。
          </p>
        </div>
      ) : null}

      {loadState.status === 'expired' ? (
        <div className="c-panel__body" role="status">
          <p className="c-pub-note">
            目录快照已过期，需刷新页面才能继续。
          </p>
        </div>
      ) : null}

      {expanded && overview ? (
        <div className="c-panel__body l-stack" id={regionId} role="region">
          <p className="c-pub-note">
            {overview.availability === 'yanked'
              ? '这个版本已撤回，以下内容仅供查看。'
              : '以下是这个版本包含的内容。'}
          </p>

          {viewError ? (
            <p className="c-pub-note" role="alert">
              这部分内容暂时无法读取，其他内容仍可查看。
            </p>
          ) : null}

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

          {visibleEntryPage ? (
            <ConsumerReleaseEntriesSection
              detail={entryDetail}
              detailOffsetCount={entryDetailOffsets.length}
              page={visibleEntryPage}
              pendingDetail={pendingViews.has('entry-detail')}
              pendingPage={pendingViews.has('entries')}
              regionId={regionId}
              onDetailHide={controller.hideEntryDetail}
              onDetailNext={controller.showNextEntryDetail}
              onDetailPrevious={controller.showPreviousEntryDetail}
              onDetailShow={controller.showEntryDetail}
              onPage={controller.showEntryPage}
            />
          ) : null}

          {visibleStylePage && visibleStylePage.totalCount > 0 ? (
            <ConsumerReleaseStylesSection
              detail={styleDetail}
              detailOffsetCount={styleDetailOffsets.length}
              page={visibleStylePage}
              pendingDetail={pendingViews.has('style-detail')}
              pendingPage={pendingViews.has('styles')}
              regionId={regionId}
              onDetailHide={controller.hideStyleDetail}
              onDetailNext={controller.showNextStyleDetail}
              onDetailPrevious={controller.showPreviousStyleDetail}
              onDetailShow={controller.showStyleDetail}
              onPage={controller.showStylePage}
            />
          ) : null}

          {visibleAssetPage && visibleAssetPage.totalCount > 0 ? (
            <ConsumerReleaseAssetsSection
              page={visibleAssetPage}
              pending={pendingViews.has('assets')}
              regionId={regionId}
              onPage={controller.showAssetPage}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
