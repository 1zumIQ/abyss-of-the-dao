'use client';
import { messages } from './messages';
import { useTranslations } from '@daoyuan/i18n/react';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { ChevronUp, X } from 'lucide-react';
import { ModalBackdrop } from '@daoyuan/catalog-modal/client/ModalBackdrop';
import {
  useRouteModalOpeningState,
  type ModalOpeningImage,
} from '@daoyuan/catalog-modal/client/RouteModalCoordinator';
import { getModalMediaStyle, syncModalSummaryHeight } from '@daoyuan/content/modal/layout';
import {
  deferModalCleanup,
  lockModalPageScrollWithReplayGuard,
  type DeferredModalCleanup,
} from '@daoyuan/catalog-modal/client/modal-page-scroll-lock';
import {
  hasWikiPortraitDimensions,
} from '@daoyuan/catalog-data/domain/character';
import { useImageComponents } from '@daoyuan/ui/image/components';
import { LoadingSkeleton } from '@daoyuan/wiki-ui/shell/LoadingSkeleton';

const modalLoadingInfoCards = Array.from({ length: 5 }, (_, index) => index);
const modalLoadingSections = Array.from({ length: 3 }, (_, index) => index);
const portraitLoadingSkeleton = (
  <LoadingSkeleton
    className="c-skeleton--modal-portrait"
    data-testid="modal-loading-portrait-skeleton"
  />
);

function modalLoadingInfoCardClassName(index: number) {
  if (index === 0) return 'c-info-grid__alias';
  if (index === 4) return 'c-info-grid__gender';
  return undefined;
}

export function CharacterModalLoadingState({
  image: imageProp,
  label: providedLabel,
  onCancel,
}: {
  image?: ModalOpeningImage;
  label?: string;
  onCancel?: () => void;
} = {}) {
  const { ProgressiveImage } = useImageComponents();
  const t = useTranslations(messages);
  const label = providedLabel ?? t('characterDetails');
  const opening = useRouteModalOpeningState();
  const image = imageProp ?? opening?.image;
  const portrait = image?.portrait;
  const imageSize = hasWikiPortraitDimensions(portrait)
    ? { width: portrait.width, height: portrait.height }
    : undefined;
  const mediaStyle = getModalMediaStyle(imageSize);
  const dialogRef = useRef<HTMLElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const summary = summaryRef.current;
    if (!dialog || !summary) return;
    const sync = () => syncModalSummaryHeight(dialog, summary);
    sync();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync);
    observer?.observe(summary);
    return () => observer?.disconnect();
  }, []);

  const cleanupRef = useRef<DeferredModalCleanup | null>(null);

  useEffect(() => {
    const restorePageScroll = lockModalPageScrollWithReplayGuard(cleanupRef);
    return () => {
      deferModalCleanup(cleanupRef, restorePageScroll);
    };
  }, []);

  return (
    <ModalBackdrop onDismiss={onCancel}>
      <div className="l-modal-wrapper">
        <section
          ref={dialogRef}
          className="c-character-modal c-modal-portrait c-character-modal--fg c-character-modal--route c-character-modal--loading is-idle"
          style={mediaStyle}
          role="dialog"
          aria-modal="true"
          aria-label={label}
          aria-busy="true"
        >
          <div className="c-character-modal__absolute-controls" aria-hidden={onCancel ? undefined : 'true'}>
            <LoadingSkeleton className="c-skeleton--icon-button c-desktop-only" />
            <LoadingSkeleton className="c-skeleton--icon-button c-desktop-only" />
            {onCancel ? (
              <button
                type="button"
                className="c-icon-button c-character-modal__control-btn c-character-modal__close-btn"
                aria-label={t('cancelOpeningDetails')}
                onClick={onCancel}
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            ) : (
              <LoadingSkeleton className="c-skeleton--icon-button" />
            )}
          </div>

          <div
            data-testid="modal-loading-portrait"
            className={[
              'c-character-modal__media',
              'c-modal-portrait__media',
              'c-character-modal__media--loading',
              portrait ? 'c-character-modal__media--opening' : '',
            ].filter(Boolean).join(' ')}
            style={mediaStyle}
            aria-hidden="true"
          >
            {portrait ? (
              <ProgressiveImage
                source={portrait}
                handoff={image.handoff}
                alt=""
                className="c-character-modal__media-image--opening"
                fallback={portraitLoadingSkeleton}
                loadingFallback={portraitLoadingSkeleton}
              />
            ) : (
              portraitLoadingSkeleton
            )}
          </div>

          <div className="c-character-modal__content c-modal-portrait__content c-scroll-region">
            <div ref={summaryRef} className="c-character-modal__summary c-modal-portrait__summary">
              <div className="c-character-modal__header">
                <div className="c-character-modal__title-stack">
                  <div className="c-character-modal__title-row">
                    <LoadingSkeleton className="c-skeleton--modal-title" />
                    <LoadingSkeleton className="c-character-gender-symbol c-skeleton--gender" />
                    <LoadingSkeleton className="c-skeleton--version-tag" />
                  </div>
                </div>
                <div className="c-character-modal__mobile-action-menu" aria-hidden="true">
                  <LoadingSkeleton className="c-skeleton--icon-button" />
                </div>
              </div>

              <div className="c-info-grid c-info-grid--loading" aria-hidden="true">
                {modalLoadingInfoCards.map((index) => (
                  <div key={index} className={modalLoadingInfoCardClassName(index)}>
                    <LoadingSkeleton className="c-skeleton--info-label" />
                    <LoadingSkeleton className={index === 4 ? 'c-skeleton--info-value c-skeleton--info-value-long' : 'c-skeleton--info-value'} />
                  </div>
                ))}
              </div>
            </div>

            <section className="c-character-modal__markdown-section c-character-modal__markdown-section--loading c-modal-portrait__loading-body" aria-hidden="true">
              {modalLoadingSections.map((index) => (
                <div className="c-markdown c-markdown--loading" key={index}>
                  <LoadingSkeleton className="c-skeleton--markdown-heading" />
                  <LoadingSkeleton className="c-skeleton--line" />
                  <LoadingSkeleton className={index === 1 ? 'c-skeleton--line c-skeleton--line-short' : 'c-skeleton--line c-skeleton--line-medium'} />
                </div>
              ))}
            </section>
          </div>
        </section>

        <button type="button" className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--prev" disabled aria-label={t('previousCharacterButton')} aria-hidden="true" tabIndex={-1} />
        <button type="button" className="c-modal-wrapper__desktop-nav-btn c-modal-wrapper__desktop-nav-btn--next" disabled aria-label={t('nextCharacterButton')} aria-hidden="true" tabIndex={-1} />
      </div>

      <span
        className="c-character-modal__mobile-scroll-arrow-container c-character-modal__mobile-scroll-arrow-container--loading"
        aria-hidden="true"
      >
        <ChevronUp aria-hidden="true" className="c-character-modal__mobile-scroll-arrow" />
      </span>

      <div role="status" className="sr-only">
        {t('readingCharacterDetails')}</div>
    </ModalBackdrop>
  );
}

export function LoreModalLoadingState({
  label: providedLabel,
  onCancel,
}: {
  label?: string;
  onCancel?: () => void;
} = {}) {
  const t = useTranslations(messages);
  const label = providedLabel ?? t('openingLoreEntry');
  const cleanupRef = useRef<DeferredModalCleanup | null>(null);

  useEffect(() => {
    const restorePageScroll = lockModalPageScrollWithReplayGuard(cleanupRef);
    return () => {
      deferModalCleanup(cleanupRef, restorePageScroll);
    };
  }, []);

  return (
    <ModalBackdrop onDismiss={onCancel}>
      <div className="l-modal-wrapper">
        <section
          className="c-character-modal c-modal-frame__dialog c-modal-entry c-character-modal--fg c-character-modal--route c-lore-modal c-lore-modal--loading is-idle"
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
                aria-label={t('cancelOpeningEntry')}
                onClick={onCancel}
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            ) : (
              <LoadingSkeleton className="c-skeleton--icon-button" />
            )}
          </div>

          <div className="c-character-modal__content c-modal-entry__content c-lore-modal__content c-scroll-region">
            <div className="c-character-modal__summary c-modal-entry__summary c-lore-modal__summary">
              <div className="c-character-modal__header">
                <div className="c-character-modal__title-stack">
                  <div className="c-character-modal__title-row">
                    <LoadingSkeleton className="c-skeleton--modal-title" />
                    <LoadingSkeleton className="c-skeleton--version-tag" />
                    <LoadingSkeleton className="c-skeleton--badge" />
                  </div>
                </div>
              </div>

              <div className="c-info-grid c-info-grid--loading c-lore-info-grid" aria-hidden="true">
                <div>
                  <LoadingSkeleton className="c-skeleton--info-label" />
                  <LoadingSkeleton className="c-skeleton--info-value" />
                </div>
                <div className="c-info-grid__alias">
                  <LoadingSkeleton className="c-skeleton--info-label" />
                  <LoadingSkeleton className="c-skeleton--info-value c-skeleton--info-value-long" />
                </div>
              </div>
            </div>

            <section className="c-character-modal__markdown-section c-character-modal__markdown-section--loading" aria-hidden="true">
              {modalLoadingSections.map((index) => (
                <div className="c-markdown c-markdown--loading" key={index}>
                  <LoadingSkeleton className="c-skeleton--markdown-heading" />
                  <LoadingSkeleton className="c-skeleton--line" />
                  <LoadingSkeleton className={index === 1 ? 'c-skeleton--line c-skeleton--line-short' : 'c-skeleton--line c-skeleton--line-medium'} />
                </div>
              ))}
            </section>
          </div>
        </section>
      </div>

      <div role="status" className="sr-only">
        {t('readingLoreEntry')}</div>
    </ModalBackdrop>
  );
}
