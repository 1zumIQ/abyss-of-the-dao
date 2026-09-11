'use client';

import { useEffect, useLayoutEffect, useRef } from 'react';
import { ChevronUp, X } from 'lucide-react';
import { ModalBackdrop } from '@/modules/catalog/modal/client/ModalBackdrop';
import {
  useRouteModalOpeningState,
  type ModalOpeningImage,
} from '@/modules/catalog/modal/client/RouteModalCoordinator';
import { getModalMediaStyle, syncModalSummaryHeight } from '@daoyuan/catalog/modal/layout';
import {
  deferModalCleanup,
  lockModalPageScrollWithReplayGuard,
  type DeferredModalCleanup,
} from '@/modules/catalog/modal/client/modal-page-scroll-lock';
import {
  hasWikiPortraitDimensions,
} from '@/modules/catalog/character/contracts';
import { ProgressiveImage } from '@/platform/image/client';
import { LoadingSkeleton } from '@/shared/ui/LoadingSkeleton';

const modalLoadingInfoCards = Array.from({ length: 5 }, (_, index) => index);
const modalLoadingSections = Array.from({ length: 3 }, (_, index) => index);
const portraitLoadingSkeleton = (
  <LoadingSkeleton
    className="c-loading-skeleton--modal-portrait"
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
  label = '人物详情',
  onCancel,
}: {
  image?: ModalOpeningImage;
  label?: string;
  onCancel?: () => void;
} = {}) {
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
                    <LoadingSkeleton className="c-loading-skeleton--modal-title" />
                    <LoadingSkeleton className="c-character-gender-symbol c-loading-skeleton--gender" />
                    <LoadingSkeleton className="c-loading-skeleton--version-tag" />
                  </div>
                </div>
                <div className="c-character-modal__mobile-action-menu" aria-hidden="true">
                  <LoadingSkeleton className="c-loading-skeleton--icon-button" />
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

            <section className="c-character-modal__markdown-section c-character-modal__markdown-section--loading c-modal-portrait__loading-body" aria-hidden="true">
              {modalLoadingSections.map((index) => (
                <div className="c-markdown c-markdown--loading" key={index}>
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
    </ModalBackdrop>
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
                aria-label="取消打开词条"
                onClick={onCancel}
              >
                <X aria-hidden="true" className="size-5" />
              </button>
            ) : (
              <LoadingSkeleton className="c-loading-skeleton--icon-button" />
            )}
          </div>

          <div className="c-character-modal__content c-modal-entry__content c-lore-modal__content c-scroll-region">
            <div className="c-character-modal__summary c-modal-entry__summary c-lore-modal__summary">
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
                <div className="c-markdown c-markdown--loading" key={index}>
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
    </ModalBackdrop>
  );
}
