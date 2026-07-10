'use client';

/* eslint-disable @next/next/no-img-element -- Opening modal previews use direct CDN thumbnails. */
import { useEffect, useRef } from 'react';
import { ChevronUp, X } from 'lucide-react';
import { getModalMediaStyle, type ModalImageSize } from './modalMedia';
import {
  deferModalCleanup,
  lockModalPageScrollWithReplayGuard,
  type DeferredModalCleanup,
} from './modalPageScrollLock';
import { useModalInteractionContext } from './ModalInteractionProvider';

const galleryLoadingCards = Array.from({ length: 8 }, (_, index) => index);
const galleryLoadingFilterGroups = ['性别', '世界', '境界', '宗门/势力'] as const;
const modalLoadingInfoCards = Array.from({ length: 5 }, (_, index) => index);
const modalLoadingSections = Array.from({ length: 3 }, (_, index) => index);

function LoadingSkeleton({ className = '' }: { className?: string }) {
  return <span className={['c-loading-skeleton', className].filter(Boolean).join(' ')} aria-hidden="true" />;
}

function modalLoadingInfoCardClassName(index: number) {
  if (index === 0) return 'c-info-grid__alias';
  if (index === 4) return 'c-info-grid__gender';
  return undefined;
}

function VersionControlLoading() {
  return (
    <div className="c-image-version-control c-image-version-control--loading" aria-hidden="true">
      <LoadingSkeleton className="c-loading-skeleton--icon" />
      <LoadingSkeleton className="c-loading-skeleton--label" />
      <LoadingSkeleton className="c-loading-skeleton--select" />
    </div>
  );
}

function GalleryFilterLoading() {
  return (
    <section className="c-filter-panel c-filter-panel--loading" aria-label="人物筛选加载中">
      <div className="c-filter-panel__toolbar">
        <div className="c-filter-panel__search c-filter-panel__search--loading" aria-hidden="true">
          <LoadingSkeleton className="c-loading-skeleton--search" />
        </div>

        <div className="c-filter-panel__toolbar-status" aria-hidden="true">
          <div className="c-filter-panel__toolbar-meta">
            <LoadingSkeleton className="c-loading-skeleton--badge" />
            <LoadingSkeleton className="c-loading-skeleton--badge c-loading-skeleton--badge-short" />
          </div>

          <div className="c-filter-panel__toolbar-actions">
            <LoadingSkeleton className="c-loading-skeleton--icon-button" />
            <LoadingSkeleton className="c-loading-skeleton--control" />
            <LoadingSkeleton className="c-loading-skeleton--icon-button" />
          </div>

          <div className="c-filter-panel__actions">
            <LoadingSkeleton className="c-loading-skeleton--filter-button" />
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

function GalleryCardLoading({ index }: { index: number }) {
  return (
    <article className="c-character-card c-character-card--loading" aria-hidden="true">
      <div className="c-character-card__open-btn">
        <LoadingSkeleton className="c-character-card__image-skeleton" />
        <div className="c-character-card__body">
          <div className="c-character-card__heading">
            <div className="c-character-card__title-line">
              <LoadingSkeleton className="c-loading-skeleton--card-title" />
              <LoadingSkeleton className="c-loading-skeleton--gender" />
            </div>
            <LoadingSkeleton className="c-loading-skeleton--affiliation" />
          </div>
          <div className="c-gallery-loading__summary-lines">
            <LoadingSkeleton className="c-loading-skeleton--line" />
            <LoadingSkeleton className={index % 3 === 0 ? 'c-loading-skeleton--line c-loading-skeleton--line-short' : 'c-loading-skeleton--line c-loading-skeleton--line-medium'} />
          </div>
          <div className="c-character-card__badges">
            <LoadingSkeleton className="c-loading-skeleton--badge" />
            <LoadingSkeleton className="c-loading-skeleton--badge c-loading-skeleton--badge-short" />
          </div>
        </div>
      </div>
      <LoadingSkeleton className="c-loading-skeleton--favorite-bookmark" />
    </article>
  );
}

export function GalleryLoadingState() {
  return (
    <main className="l-app-shell c-gallery-loading" aria-busy="true">
      <div className="c-gallery-loading__page" aria-hidden="true">
        <header className="c-page-header">
          <div className="c-page-header__copy">
            <h1>《道渊》人物小全</h1>
          </div>
          <div className="c-page-header__version-control">
            <LoadingSkeleton className="c-loading-skeleton--changelog-btn" />
            <div className="c-page-header__version-select-wrapper">
              <VersionControlLoading />
            </div>
          </div>
        </header>

        <div className="l-content-layout">
          <GalleryFilterLoading />

          <div className="l-results-panel">
            <section className="l-character-grid c-gallery-loading__grid" aria-label="人物列表加载中">
              {galleryLoadingCards.map((index) => (
                <GalleryCardLoading key={index} index={index} />
              ))}
            </section>
          </div>
        </div>
      </div>

      <div className="c-gallery-loading__stage" role="status" aria-live="polite">
        <div className="c-gallery-loading__focus">
          <div className="c-gallery-loading__sigil" aria-hidden="true">
            <span className="c-gallery-loading__sigil-ring" />
            <span className="c-gallery-loading__sigil-ring c-gallery-loading__sigil-ring--inner" />
            <span className="c-gallery-loading__sigil-core" />
          </div>
          <p className="c-gallery-loading__message">正在铺开人物谱卷</p>
          <p className="c-gallery-loading__hint">道渊卷页将至</p>
        </div>
      </div>
    </main>
  );
}

export function CharacterModalLoadingState({
  imageThumb: imageThumbProp,
  imageSize: imageSizeProp,
  label = '人物详情',
  onCancel,
}: {
  imageThumb?: string;
  imageSize?: ModalImageSize;
  label?: string;
  onCancel?: () => void;
} = {}) {
  const modalInteraction = useModalInteractionContext();
  const imageThumb = imageThumbProp ?? modalInteraction?.openingImageThumb;
  const imageSize = imageSizeProp ?? modalInteraction?.openingImageSize;
  const mediaStyle = getModalMediaStyle(imageSize);
  const cleanupRef = useRef<DeferredModalCleanup | null>(null);

  useEffect(() => {
    const restorePageScroll = lockModalPageScrollWithReplayGuard(cleanupRef);
    return () => {
      deferModalCleanup(cleanupRef, restorePageScroll);
    };
  }, []);

  return (
    <div className="l-modal-backdrop" role="presentation" onMouseDown={onCancel}>
      <div className="l-modal-wrapper" onMouseDown={onCancel ? (event) => event.stopPropagation() : undefined}>
        <section
          className="c-character-modal c-character-modal--fg c-character-modal--route c-character-modal--loading is-idle"
          style={mediaStyle}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          aria-busy="true"
        >
          <div className="c-character-modal__absolute-controls" aria-hidden={onCancel ? undefined : 'true'}>
            <LoadingSkeleton className="c-loading-skeleton--icon-button c-desktop-only" />
            <LoadingSkeleton className="c-loading-skeleton--icon-button c-desktop-only" />
            {onCancel ? (
              <button
                type="button"
                className="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
                aria-label="取消打开详情"
                onClick={onCancel}
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            ) : (
              <LoadingSkeleton className="c-loading-skeleton--icon-button" />
            )}
          </div>

          <div
            className={[
              'c-character-modal__media',
              'c-character-modal__media--loading',
              imageThumb ? 'c-character-modal__media--opening' : '',
            ].filter(Boolean).join(' ')}
            style={mediaStyle}
            aria-hidden="true"
          >
            {imageThumb ? (
              <>
                <div
                  className="c-character-modal__media-blur-bg"
                  style={{ backgroundImage: `url("${imageThumb}")` }}
                />
                <img
                  src={imageThumb}
                  alt=""
                  className="c-character-modal__media-image--thumb c-character-modal__media-image--opening"
                  loading="eager"
                  decoding="async"
                />
              </>
            ) : null}
            <LoadingSkeleton className="c-loading-skeleton--modal-portrait" />
          </div>

          <div className="c-character-modal__content">
            <div className="c-character-modal__mobile-action-menu" aria-hidden="true">
              <LoadingSkeleton className="c-loading-skeleton--icon-button" />
            </div>

            <div className="c-character-modal__summary">
              <div className="c-character-modal__header">
                <div className="c-character-modal__title-stack">
                  <div className="c-character-modal__title-row">
                    <LoadingSkeleton className="c-loading-skeleton--modal-title" />
                    <LoadingSkeleton className="c-loading-skeleton--gender" />
                    <LoadingSkeleton className="c-loading-skeleton--version-tag" />
                  </div>
                </div>
              </div>

              <div className="c-info-grid c-info-grid--loading" aria-hidden="true">
                {modalLoadingInfoCards.map((index) => (
                  <div key={index} className={modalLoadingInfoCardClassName(index)}>
                    <LoadingSkeleton className="c-loading-skeleton--info-label" />
                    <LoadingSkeleton className={index === 4 ? 'c-loading-skeleton--info-value c-loading-skeleton--info-value-long' : 'c-loading-skeleton--info-value'} />
                  </div>
                ))}
              </div>
            </div>

            <section className="c-character-modal__markdown-section c-character-modal__markdown-section--loading" aria-hidden="true">
              {modalLoadingSections.map((index) => (
                <div className="c-markdown-body c-markdown-body--loading" key={index}>
                  <LoadingSkeleton className="c-loading-skeleton--markdown-heading" />
                  <LoadingSkeleton className="c-loading-skeleton--line" />
                  <LoadingSkeleton className={index === 1 ? 'c-loading-skeleton--line c-loading-skeleton--line-short' : 'c-loading-skeleton--line c-loading-skeleton--line-medium'} />
                </div>
              ))}
            </section>
          </div>
        </section>

        <button type="button" className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--prev" disabled aria-label="上一个角色" aria-hidden="true" tabIndex={-1} />
        <button type="button" className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--next" disabled aria-label="下一个角色" aria-hidden="true" tabIndex={-1} />
      </div>

      <span
        className="c-character-modal__mobile-scroll-arrow-container c-character-modal__mobile-scroll-arrow-container--loading"
        aria-hidden="true"
      >
        <ChevronUp aria-hidden="true" className="c-character-modal__mobile-scroll-arrow" />
      </span>

      <div role="status" className="sr-only">
        正在读取人物详情
      </div>
    </div>
  );
}

export function LoreModalLoadingState({
  label = '正在打开设定词条',
  onCancel,
}: {
  label?: string;
  onCancel?: () => void;
} = {}) {
  const cleanupRef = useRef<DeferredModalCleanup | null>(null);

  useEffect(() => {
    const restorePageScroll = lockModalPageScrollWithReplayGuard(cleanupRef);
    return () => {
      deferModalCleanup(cleanupRef, restorePageScroll);
    };
  }, []);

  return (
    <div className="l-modal-backdrop" role="presentation" onMouseDown={onCancel}>
      <div className="l-modal-wrapper" onMouseDown={onCancel ? (event) => event.stopPropagation() : undefined}>
        <section
          className="c-character-modal c-character-modal--fg c-character-modal--route c-lore-modal c-lore-modal--loading is-idle"
          role="dialog"
          aria-modal="true"
          aria-label={label}
          aria-busy="true"
        >
          <div className="c-character-modal__absolute-controls" aria-hidden={onCancel ? undefined : 'true'}>
            {onCancel ? (
              <button
                type="button"
                className="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
                aria-label="取消打开词条"
                onClick={onCancel}
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            ) : (
              <LoadingSkeleton className="c-loading-skeleton--icon-button" />
            )}
          </div>

          <div className="c-character-modal__content c-lore-modal__content">
            <div className="c-character-modal__summary c-lore-modal__summary">
              <div className="c-character-modal__header">
                <div className="c-character-modal__title-stack">
                  <div className="c-character-modal__title-row">
                    <LoadingSkeleton className="c-loading-skeleton--modal-title" />
                    <LoadingSkeleton className="c-loading-skeleton--version-tag" />
                    <LoadingSkeleton className="c-loading-skeleton--badge" />
                  </div>
                </div>
              </div>

              <div className="c-info-grid c-info-grid--loading c-lore-info-grid" aria-hidden="true">
                <div>
                  <LoadingSkeleton className="c-loading-skeleton--info-label" />
                  <LoadingSkeleton className="c-loading-skeleton--info-value" />
                </div>
                <div className="c-info-grid__alias">
                  <LoadingSkeleton className="c-loading-skeleton--info-label" />
                  <LoadingSkeleton className="c-loading-skeleton--info-value c-loading-skeleton--info-value-long" />
                </div>
              </div>
            </div>

            <section className="c-character-modal__markdown-section c-character-modal__markdown-section--loading" aria-hidden="true">
              {modalLoadingSections.map((index) => (
                <div className="c-markdown-body c-markdown-body--loading" key={index}>
                  <LoadingSkeleton className="c-loading-skeleton--markdown-heading" />
                  <LoadingSkeleton className="c-loading-skeleton--line" />
                  <LoadingSkeleton className={index === 1 ? 'c-loading-skeleton--line c-loading-skeleton--line-short' : 'c-loading-skeleton--line c-loading-skeleton--line-medium'} />
                </div>
              ))}
            </section>
          </div>
        </section>
      </div>

      <div role="status" className="sr-only">
        正在读取设定词条
      </div>
    </div>
  );
}
