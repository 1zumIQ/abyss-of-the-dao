'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import type { CSSProperties } from 'react';
import { AppEntranceHold } from '@daoyuan/ui/app-entrance';
import { LoadingSkeleton } from '@/shared/shell/LoadingSkeleton';
import { CharacterCardSkeleton } from "./CharacterCardSkeleton";
import type { GalleryFacet } from '../filter-characters';
import { GALLERY_REVEAL_TIMING, galleryRevealDelay } from './gallery-reveal';
import { INITIAL_STATIC_CARD_COUNT } from "./grid-window";

/** The panel's groups with about the room their options take. */
const LOADING_GROUPS = [
  { key: 'gender', options: 2 },
  { key: 'world', options: 2 },
  { key: 'realm', options: 6 },
  { key: 'affiliation', options: 16 },
] as const satisfies readonly { key: GalleryFacet; options: number }[];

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
      <div className="c-filter-panel__head" aria-hidden="true">
        <div className="c-filter-panel__bar">
          <LoadingSkeleton className="c-skeleton--filter-count" />
          <div className="c-filter-panel__tools">
            <LoadingSkeleton className="c-skeleton--control" />
            <LoadingSkeleton className="c-skeleton--quick-toggle" />
            <LoadingSkeleton className="c-skeleton--quick-toggle" />
            <LoadingSkeleton className="c-skeleton--quick-toggle" />
          </div>
        </div>
        <div className="c-filter-panel__status">
          <LoadingSkeleton className="c-skeleton--filter-status" />
        </div>
      </div>

      <div className="c-filter-panel__body" aria-hidden="true">
        {LOADING_GROUPS.map(({ key, options }) => (
          <div className={options > 2 ? 'c-filter-group' : 'c-filter-row'} key={key}>
            <div className={options > 2 ? 'c-filter-group__head' : undefined}><LoadingSkeleton className="c-skeleton--filter-title" /></div>
            <div className="c-filter-options">
              {Array.from({ length: options }, (_, index) => <LoadingSkeleton key={index} className="c-skeleton--filter-option" />)}
            </div>
          </div>
        ))}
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
