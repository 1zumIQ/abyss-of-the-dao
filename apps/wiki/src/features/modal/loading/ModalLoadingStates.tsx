'use client';
import { messages } from "./messages";
import { useTranslations } from '@daoyuan/i18n/react';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { ChevronUp, X } from 'lucide-react';
import { useRouteModalOpeningState, type ModalOpeningImage } from '@/features/modal/navigation/RouteModalCoordinator';
import { getModalMediaStyle, syncModalSummaryHeight } from '@daoyuan/modal/layout';
import { deferModalCleanup, lockModalPageScrollWithReplayGuard, ModalFrameEnvelope, type DeferredModalCleanup } from '@daoyuan/modal/frame';
import {
  hasWikiPortraitDimensions,
} from '@/shared/character/portrait';
import { useImageComponents } from '@daoyuan/ui/image/components';
import { LoadingSkeleton } from '@/shared/shell/LoadingSkeleton';

const modalLoadingFactCells = Array.from({ length: 4 }, (_, index) => index);
const modalLoadingSections = Array.from({ length: 3 }, (_, index) => index);
const portraitLoadingSkeleton = (
  <LoadingSkeleton
    className="c-skeleton--modal-portrait"
    data-testid="modal-loading-portrait-skeleton"
  />
);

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
    <ModalFrameEnvelope onDismiss={onCancel}>
        <section
          ref={dialogRef}
          className="c-character-modal c-modal-frame__dialog c-modal-portrait c-character-modal--fg c-character-modal--route c-character-modal--loading is-idle"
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

              <div className="c-facts c-facts--loading" aria-hidden="true">
                <div className="c-facts__aliases">
                  <LoadingSkeleton className="c-skeleton--facts-label" />
                  <LoadingSkeleton className="c-skeleton--facts-token" />
                  <LoadingSkeleton className="c-skeleton--facts-token c-skeleton--facts-token-wide" />
                </div>
                {modalLoadingFactCells.map((index) => (
                  <div key={index} className={index === 3 ? 'c-facts__cell c-facts__gender' : 'c-facts__cell'}>
                    <LoadingSkeleton className="c-skeleton--facts-label" />
                    <LoadingSkeleton className="c-skeleton--facts-value" />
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

      <span
        className="c-character-modal__mobile-scroll-arrow-container c-character-modal__mobile-scroll-arrow-container--loading"
        aria-hidden="true"
      >
        <ChevronUp aria-hidden="true" className="c-character-modal__mobile-scroll-arrow" />
      </span>

      <div role="status" className="sr-only">
        {t('readingCharacterDetails')}</div>
    </ModalFrameEnvelope>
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
    <ModalFrameEnvelope onDismiss={onCancel}>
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

              <div className="c-lore-keys c-lore-keys--loading c-lore-modal__facts" aria-hidden="true">
                <LoadingSkeleton className="c-skeleton--lore-keys-label" />
                <LoadingSkeleton className="c-skeleton--lore-key" />
                <LoadingSkeleton className="c-skeleton--lore-key c-skeleton--lore-key-wide" />
                <LoadingSkeleton className="c-skeleton--lore-key" />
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

      <div role="status" className="sr-only">
        {t('readingLoreEntry')}</div>
    </ModalFrameEnvelope>
  );
}
