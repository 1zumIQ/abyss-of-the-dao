'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import type { CSSProperties } from 'react';
import { AppEntranceHold } from '@daoyuan/ui/app-entrance';
import { LoadingSkeleton } from '@/shared/shell/LoadingSkeleton';
import { CharacterCardSkeleton } from "./CharacterCardSkeleton";
import { GALLERY_FACETS } from '../filter-characters';
import { GALLERY_REVEAL_TIMING, galleryRevealDelay } from './gallery-reveal';
import { INITIAL_STATIC_CARD_COUNT } from "./grid-window";

function GalleryTopbarLoading() {
  const t = useTranslations(messages);
  return (
    <header className="c-gallery-topbar" aria-hidden="true">
      <div className="c-topbar">
        <LoadingSkeleton className="c-skeleton--icon-button" />
        <span className="c-topbar__brand">{t('daoyuan')}<em>WIKI</em></span>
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
  const t = useTranslations(messages);
  return (
    <section className="c-grid-sidebar c-filter-panel c-filter-panel--loading" aria-label={t('loadingCharacterFilters')}>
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
          {GALLERY_FACETS.map((group) => (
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
 * Initial gallery placeholders use the same static window and column template as the live grid. CSS clips them to
 * one viewport to keep mobile loading compact and avoid layout shifts. On document loads the hold keeps them behind
 * the full-site preloader; they show only for client navigations into the gallery.
 */
export function GalleryLoadingState() {
  const t = useTranslations(messages);
  return (
    <main className="l-app-shell c-gallery-page c-gallery-loading" aria-busy="true">
      <AppEntranceHold />
      <GalleryTopbarLoading />

      <div className="l-content-layout">
        <GalleryFilterLoading />

        <div className="l-results-panel c-character-virtual-grid">
          <section className="l-character-grid c-gallery-loading__grid" aria-hidden="true"
            style={GALLERY_REVEAL_TIMING as CSSProperties}>
            {Array.from({ length: INITIAL_STATIC_CARD_COUNT }, (_, index) => (
              <CharacterCardSkeleton key={index} index={index} revealDelay={galleryRevealDelay(0, index)} />
            ))}
          </section>
        </div>
      </div>

      <p className="sr-only" role="status">{t('loadingCharacterList')}</p>
    </main>
  );
}
