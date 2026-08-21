'use client';

import { useEffect, useId, useRef } from 'react';

import type {
  ConsumerExactReleaseV1,
} from '@/modules/registry/domain/public-index-query';

import { ConsumerReleaseAssetsSection } from './ConsumerReleaseAssetsSection';
import {
  useConsumerReleaseDocumentController,
} from './ConsumerReleaseDocumentController';
import { ConsumerReleaseEntriesSection } from './ConsumerReleaseEntriesSection';
import { ConsumerReleaseReadmeSection } from './ConsumerReleaseReadmeSection';
import { ConsumerReleaseStylesSection } from './ConsumerReleaseStylesSection';

export interface ConsumerReleaseShowcaseProps {
  packageId: string;
  version: string;
  availability: 'available' | 'yanked';
  contentCounts: ConsumerExactReleaseV1['contentCounts'];
}

/**
 * 版本内容展示:挂载后自动读取版本文档,直接呈现 README(含图片)、
 * 条目/样式/图片清单;加载失败可原地重试,快照过期时要求刷新。
 */
export function ConsumerReleaseShowcase({
  availability,
  contentCounts,
  packageId,
  version,
}: ConsumerReleaseShowcaseProps) {
  const regionId = `release-showcase-${useId().replaceAll(':', '')}`;
  const controller = useConsumerReleaseDocumentController(packageId, version);
  const {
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
    visibleAssetPage,
    visibleEntryPage,
    visibleStylePage,
  } = controller;

  const requestedRef = useRef(false);
  useEffect(() => {
    if (requestedRef.current) return;
    requestedRef.current = true;
    void controller.load();
  });

  const chips = ([
    ['世界书', contentCounts.worldbook, 'entries'],
    ['角色', contentCounts.character, 'entries'],
    ['正则', contentCounts.regex, 'entries'],
    ['样式', contentCounts.styles, 'styles'],
    ['图片资源', contentCounts.assets, 'assets'],
  ] as const).filter(([, count]) => count > 0);

  return (
    <div className="c-pub-showcase">
      {chips.length > 0 ? (
        <nav className="c-pub-chips" aria-label="内容构成">
          {chips.map(([label, count, anchor]) => (
            <a
              className="c-pub-chip"
              href={`#${regionId}-${anchor}`}
              key={`${label}-${anchor}`}
            >
              <strong>{count}</strong>
              {label}
            </a>
          ))}
        </nav>
      ) : null}

      {loadState.status === 'loading' || loadState.status === 'idle' ? (
        <div className="c-pub-showcase__loading" role="status" aria-label="正在读取版本内容">
          <span className="c-skeleton c-pub-showcase__loading-line" />
          <span className="c-skeleton c-pub-showcase__loading-line" />
          <span className="c-skeleton c-pub-showcase__loading-line c-pub-showcase__loading-line--short" />
        </div>
      ) : null}

      {loadState.status === 'error' ? (
        <div role="alert">
          <p className="c-pub-note">
            暂时无法读取版本内容。{' '}
            <button
              className="c-button c-button--ghost c-button--sm"
              type="button"
              onClick={() => void controller.load()}
            >
              重新读取
            </button>
          </p>
        </div>
      ) : null}

      {loadState.status === 'expired' ? (
        <p className="c-pub-note" role="status">
          目录快照已过期，需刷新页面才能继续。
        </p>
      ) : null}

      {overview ? (
        <>
          {availability === 'yanked' ? (
            <p className="c-pub-note">这个版本已撤回，以下内容仅供查看。</p>
          ) : null}

          {viewError ? (
            <p className="c-pub-note" role="alert">
              这部分内容暂时无法读取，其他内容仍可查看。
            </p>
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
        </>
      ) : null}
    </div>
  );
}
