'use client';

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
  availability: 'available' | 'yanked';
  /** 分区锚点 id 前缀;hero 内容芯片跳转时传入,缺省内部生成。 */
  regionId?: string;
}

/**
 * 版本内容展示:挂载后自动读取版本文档,按 图片资源(横向画廊)→ 版本说明 →
 * 条目 → 样式 → 开局预设 的阅读顺序呈现;加载失败可原地重试,快照过期时要求刷新。
 */
export function ConsumerReleaseShowcase({
  availability,
  packageId,
  packageName = packageId,
  presetOnly = false,
  regionId: regionIdProp,
  version,
}: ConsumerReleaseShowcaseProps) {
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
            <RefreshActionButton
              label="重新读取"
              onClick={controller.load}
              size="icon-sm"
              variant="ghost"
            />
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

      {/* 预览模态挂在 showcase 根部:fixed 背板不能落在带入场 transform 的
          section 内(transform 会成为 fixed 后代的包含块)。 */}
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
