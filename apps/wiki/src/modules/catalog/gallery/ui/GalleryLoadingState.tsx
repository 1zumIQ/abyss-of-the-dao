'use client';

import { LoadingSkeleton } from '@/shared/ui/LoadingSkeleton';
import { CharacterCardSkeleton } from './CharacterCardSkeleton';
import { INITIAL_STATIC_CARD_COUNT } from './grid-window';

// Same window as the grid's own first paint; the auto-fill column template below
// then spreads them over exactly the rows the real cards will occupy.
const galleryLoadingCards = Array.from({ length: INITIAL_STATIC_CARD_COUNT }, (_, index) => index);
const galleryLoadingFilterGroups = ['性别', '世界', '境界', '宗门/势力'] as const;

function GalleryTopbarLoading() {
  return (
    <header className="c-gallery-topbar" aria-hidden="true">
      <div className="c-topbar">
        <LoadingSkeleton className="c-loading-skeleton--icon-button" />
        <span className="c-topbar__brand">道渊 <em>WIKI</em></span>
        <LoadingSkeleton className="c-loading-skeleton--control" />
        <LoadingSkeleton className="c-loading-skeleton--control" />
        <div className="c-topbar__search">
          <LoadingSkeleton className="c-loading-skeleton--search" />
        </div>
        <div className="c-topbar__actions">
          <LoadingSkeleton className="c-loading-skeleton--icon-button" />
          <LoadingSkeleton className="c-loading-skeleton--icon-button" />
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
            <LoadingSkeleton className="c-loading-skeleton--badge" />
          </div>

          <div className="c-filter-panel__toolbar-actions">
            <LoadingSkeleton className="c-loading-skeleton--quick-toggle" />
            <LoadingSkeleton className="c-loading-skeleton--control" />
            <LoadingSkeleton className="c-loading-skeleton--quick-toggle" />
            <LoadingSkeleton className="c-loading-skeleton--quick-toggle" />
            <LoadingSkeleton className="c-loading-skeleton--quick-toggle" />
          </div>
        </div>
      </div>

      <div className="c-filter-panel__desktop" aria-hidden="true">
        <div className="c-filter-panel__groups">
          {galleryLoadingFilterGroups.map((group) => (
            <div className="c-filter-group c-filter-group--loading" key={group}>
              <div className="c-filter-group__head">
                <LoadingSkeleton className="c-loading-skeleton--group-title" />
                <LoadingSkeleton className="c-loading-skeleton--tiny-action" />
                <LoadingSkeleton className="c-loading-skeleton--tiny-action" />
              </div>
              <div className="c-filter-group__options">
                <LoadingSkeleton className="c-loading-skeleton--option" />
                <LoadingSkeleton className="c-loading-skeleton--option c-loading-skeleton--option-long" />
                <LoadingSkeleton className="c-loading-skeleton--option" />
                <LoadingSkeleton className="c-loading-skeleton--option c-loading-skeleton--option-short" />
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export function GalleryLoadingState({ stageOnly = false }: { stageOnly?: boolean } = {}) {
  return (
    <main
      className={stageOnly
        ? 'c-gallery-loading c-gallery-loading--stage-only'
        : 'l-app-shell c-gallery-page c-gallery-loading'}
      aria-busy="true"
    >
      {!stageOnly ? (
        <div className="c-gallery-loading__page" aria-hidden="true">
          <GalleryTopbarLoading />

          <div className="l-content-layout">
            <GalleryFilterLoading />

            <div className="l-results-panel c-character-virtual-grid">
              <section className="l-character-grid c-gallery-loading__grid" aria-label="人物列表加载中">
                {galleryLoadingCards.map((index) => (
                  <CharacterCardSkeleton key={index} index={index} />
                ))}
              </section>
            </div>
          </div>
        </div>
      ) : null}

      <div className="c-gallery-loading__stage" role="status" aria-live="polite">
        <div className="c-gallery-loading__focus">
          <div className="c-gallery-loading__sigil" aria-hidden="true">
            <span className="c-gallery-loading__sigil-ring" />
            <span className="c-gallery-loading__sigil-ring c-gallery-loading__sigil-ring--inner" />
            <span className="c-gallery-loading__sigil-core" />
          </div>
          <p className="c-gallery-loading__message">正在加载人物列表…</p>
          <p className="c-gallery-loading__hint">人物资料即将显示</p>
        </div>
      </div>
    </main>
  );
}
