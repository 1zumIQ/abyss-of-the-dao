'use client';

import { LoadingSkeleton } from '@/shared/ui/LoadingSkeleton';
import { CharacterCardSkeleton } from './CharacterCardSkeleton';
import { INITIAL_STATIC_CARD_COUNT } from './grid-window';

const galleryLoadingFilterGroups = ['性别', '世界', '境界', '宗门/势力'] as const;

function GalleryTopbarLoading() {
  return (
    <header className="c-gallery-topbar" aria-hidden="true">
      <div className="c-topbar">
        <LoadingSkeleton className="c-skeleton--icon-button" />
        <span className="c-topbar__brand">道渊 <em>WIKI</em></span>
        <LoadingSkeleton className="c-skeleton--control" />
        <LoadingSkeleton className="c-skeleton--control" />
        <div className="c-topbar__search">
          <LoadingSkeleton className="c-skeleton--search" />
        </div>
        <div className="c-topbar__actions">
          <LoadingSkeleton className="c-skeleton--icon-button" />
          <LoadingSkeleton className="c-skeleton--icon-button" />
        </div>
      </div>
    </header>
  );
}

function GalleryFilterLoading() {
  return (
    <section className="c-filter-panel c-filter-panel--loading" aria-label="人物筛选加载中">
      <div className="c-filter-panel__toolbar">
        <div className="c-filter-panel__toolbar-status" aria-hidden="true">
          <div className="c-filter-panel__toolbar-meta">
            <LoadingSkeleton className="c-skeleton--badge" />
          </div>

          <div className="c-filter-panel__toolbar-actions">
            <LoadingSkeleton className="c-skeleton--quick-toggle" />
            <LoadingSkeleton className="c-skeleton--control" />
            <LoadingSkeleton className="c-skeleton--quick-toggle" />
            <LoadingSkeleton className="c-skeleton--quick-toggle" />
            <LoadingSkeleton className="c-skeleton--quick-toggle" />
          </div>
        </div>
      </div>

      <div className="c-filter-panel__desktop" aria-hidden="true">
        <div className="c-filter-panel__groups">
          {galleryLoadingFilterGroups.map((group) => (
            <div className="c-filter-group c-filter-group--loading" key={group}>
              <div className="c-filter-group__head">
                <LoadingSkeleton className="c-skeleton--group-title" />
                <LoadingSkeleton className="c-skeleton--tiny-action" />
                <LoadingSkeleton className="c-skeleton--tiny-action" />
              </div>
              <div className="c-filter-group__options">
                <LoadingSkeleton className="c-skeleton--option" />
                <LoadingSkeleton className="c-skeleton--option c-skeleton--option-long" />
                <LoadingSkeleton className="c-skeleton--option" />
                <LoadingSkeleton className="c-skeleton--option c-skeleton--option-short" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/**
 * 画廊的首屏加载壳:页面 chrome 的骨架 + 结果区的一屏骨架。片数就是网格测量前的
 * 静态窗口——骨架与替换它的网格铺同一份窗口、同一个列模板(`.l-character-grid`),
 * 因此同列同瓦片尺寸、替换时首屏不跳。摊开的骨架块由 CSS 裁到一屏之内
 * (`c-gallery-loading__grid`),手机上不会铺出三屏占位。
 */
export function GalleryLoadingState() {
  return (
    <main className="l-app-shell c-gallery-page c-gallery-loading" aria-busy="true">
      <GalleryTopbarLoading />

      <div className="l-content-layout">
        <GalleryFilterLoading />

        <div className="l-results-panel c-character-virtual-grid">
          <div className="c-reveal-progress c-gallery-loading__progress" />
          <section className="l-character-grid c-gallery-loading__grid" aria-hidden="true">
            {Array.from({ length: INITIAL_STATIC_CARD_COUNT }, (_, index) => (
              <CharacterCardSkeleton key={index} index={index} />
            ))}
          </section>
        </div>
      </div>

      <p className="sr-only" role="status">正在加载人物列表…</p>
    </main>
  );
}
