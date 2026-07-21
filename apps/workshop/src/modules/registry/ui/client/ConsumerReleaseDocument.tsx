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
          <h2 className="c-panel__title" id={`${regionId}-title`}>版本完整内容</h2>
          <span className="c-panel__meta">仅在当前标签页按需验证</span>
        </div>
        <button
          className="c-btn c-btn--secondary c-btn--sm"
          type="button"
          aria-controls={regionId}
          aria-expanded={expanded}
          disabled={loadState.status === 'loading'}
          onClick={() => void open()}
        >
          {loadState.status === 'loading'
            ? '正在验证…'
            : expanded && loadState.status === 'ready'
              ? '收起完整内容'
              : loadState.status === 'error'
                ? '重新读取并验证'
                : '读取并验证完整内容'}
        </button>
      </div>

      {loadState.status === 'error' ? (
        <div className="c-panel__body" role="alert">
          <p className="c-pub-note">
            这个版本的完整内容暂时无法验证。目录摘要仍可继续只读查看。
          </p>
        </div>
      ) : null}

      {expanded && overview ? (
        <div className="c-panel__body l-stack" id={regionId} role="region">
          <p className="c-pub-note">
            内容已按当前固定目录中的精确哈希、长度、版本与发布物身份完成验证。
            {overview.availability === 'yanked'
              ? ' 这个历史版本已撤回，以下内容仅供只读检查。'
              : ''}
          </p>

          {viewError ? (
            <p className="c-pub-note" role="alert">
              当前片段暂时无法读取；已经验证的摘要与其他片段仍可继续查看。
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
