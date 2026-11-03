'use client';

import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage, useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';

import { DismissableLayer, type DismissableLayerProps } from '@radix-ui/react-dismissable-layer';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { animateGridReflow } from '@daoyuan/ui/grid-reflow';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Activity, type ReactNode, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import dynamic from 'next/dynamic';

import { WorkshopPreviewFailureNotices } from '@daoyuan/previewer/workshop/session/WorkshopPreviewFailureNotices';
import type { WorkshopPreviewContextValue } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';
import { SectionHead } from '@daoyuan/ui/section-head';

import { workshopPreviewSessionStatus } from './presentation';
import { PanelActions } from './PanelActions';
import { FullPreviewLink } from './FullPreviewLink';
import { useRepairFeedback } from './useRepairFeedback';
import styles from './workshop-preview-panel.module.css';

const LazyGraphExplorer = dynamic(
  () => import('./GraphExplorer').then((module) => module.GraphExplorer),
  { loading: () => <p role="status"><LocalizedMessage message={selectMessage(localPreviewMessages, 'loading_preview')} /></p>, ssr: false },
);

const TOAST_VIEWPORT_BOTTOM_PROPERTY = '--toast-viewport-bottom';

export interface PreviewPanelContentProps {
  applyAction?: ReactNode;
  expanded: boolean;
  onExpandedChange(expanded: boolean): void;
  preview: WorkshopPreviewContextValue;
}

export function PreviewPanelContent({
  applyAction,
  expanded,
  onExpandedChange,
  preview,
}: PreviewPanelContentProps) {
  const t = useTranslations(localPreviewMessages);
  const headingId = useId();
  const contentId = useId();
  const dockRef = useRef<HTMLElement>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const outsidePointerRef = useRef<AbortController | null>(null);
  const status = workshopPreviewSessionStatus(preview.state, t);
  const repairFeedback = useRepairFeedback();
  // Keep the server-rendered desktop shell; CSS already hides it on mobile.
  const [desktop, setDesktop] = useState(true);

  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 40rem)');
    const updateViewport = () => setDesktop(!mobile.matches);
    updateViewport();
    mobile.addEventListener('change', updateViewport);
    return () => mobile.removeEventListener('change', updateViewport);
  }, []);

  useLayoutEffect(() => {
    if (!desktop || expanded) return;
    const dock = dockRef.current;
    if (!dock) return;
    const root = document.documentElement;
    let frame = 0;
    const updateToastClearance = () => {
      frame = 0;
      const bounds = dock.getBoundingClientRect();
      if (bounds.height === 0 || bounds.bottom <= 0 || bounds.top >= window.innerHeight) {
        root.style.removeProperty(TOAST_VIEWPORT_BOTTOM_PROPERTY);
        return;
      }
      // The portal lives outside the dock, so expose its measured top as the toast stack's bottom clearance.
      root.style.setProperty(
        TOAST_VIEWPORT_BOTTOM_PROPERTY,
        `calc(${Math.max(0, window.innerHeight - bounds.top)}px + var(--space-3))`,
      );
    };
    const scheduleUpdate = () => {
      if (!frame) frame = window.requestAnimationFrame(updateToastClearance);
    };
    updateToastClearance();
    window.addEventListener('scroll', scheduleUpdate, { passive: true });
    window.addEventListener('resize', scheduleUpdate);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(scheduleUpdate);
    observer?.observe(dock);
    if (dock.parentElement) observer?.observe(dock.parentElement);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      root.style.removeProperty(TOAST_VIEWPORT_BOTTOM_PROPERTY);
    };
  }, [desktop, expanded]);

  useEffect(() => () => outsidePointerRef.current?.abort(), [desktop, expanded]);

  const changeExpanded = (nextExpanded: boolean, restoreFocus = false) => {
    animateGridReflow(() => {
      flushSync(() => onExpandedChange(nextExpanded));
      if (restoreFocus) toggleRef.current?.focus({ preventScroll: true });
    });
  };

  const dismissAfterOutsideClick: NonNullable<DismissableLayerProps['onPointerDownOutside']> = (event) => {
    const pointerDown = event.detail.originalEvent;
    // A new outside interaction supersedes any click waiter left by a press that never clicked.
    outsidePointerRef.current?.abort();
    // Radix already waits for the click itself when the outside interaction is touch.
    if (pointerDown.pointerType === 'touch') return;
    // Middle/right/pen-barrel presses emit auxclick or contextmenu, never click. Return before
    // preventDefault so Radix still dismisses immediately on pointerdown for them.
    if (pointerDown.button !== 0) return;
    // Let the outside control finish its click before the dock's height changes.
    event.preventDefault();
    const controller = new AbortController();
    outsidePointerRef.current = controller;
    const { signal } = controller;
    // UI Events targets a click at the nearest common inclusive ancestor of the press and release
    // targets. Pressing a child and releasing on its parent button therefore yields a click on the
    // parent, with the pressed child absent from the click path. Any click caused by this press
    // targets a node in the press path; an unrelated later click does not.
    const pressPath = pointerDown.composedPath();
    document.addEventListener('click', (click) => {
      controller.abort();
      // Keyboard activation clicks a focused control with detail 0; only this press's pointer click counts.
      if (click.detail > 0 && click.target instanceof Node && pressPath.includes(click.target)) {
        changeExpanded(false);
      }
    }, { once: true, signal });
    // A press that ends without a click still dismisses, matching Radix's pointerdown dismissal: a
    // cancelled gesture or a context menu (macOS Ctrl+click) never completes the outside action.
    for (const type of ['pointercancel', 'contextmenu'] as const) {
      document.addEventListener(type, () => {
        controller.abort();
        changeExpanded(false);
      }, { once: true, signal });
    }
    // Capture so a repeated outside press aborts the stale waiter before Radix opens a new one.
    document.addEventListener('pointerdown', () => controller.abort(), {
      capture: true, once: true, signal,
    });
  };

  const content = (
    <section
      ref={dockRef}
      aria-labelledby={headingId}
      // The dock joins the site entrance as its last, separate participant.
      className={`${styles.dock} c-app-entrance__panel`}
      data-expanded={expanded}
      role="region"
    >
      <SectionHead
        actions={
          <>
            <PanelActions
              applyAction={applyAction}
              bare
              onRepairFeedback={repairFeedback.report}
              preview={preview}
            />
            <FullPreviewLink />
            <Button
              ref={toggleRef}
              aria-label={expanded ? t("collapse_preview") : t("expand_preview")}
              title={expanded ? t("collapse_preview") : t("expand_preview")}
              size="icon"
              aria-controls={contentId}
              aria-expanded={expanded}
              onClick={() => changeExpanded(!expanded, true)}
              type="button"
              variant="outline"
            >
              {expanded ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
            </Button>
          </>
        }
        actionsLabel={t("preview_actions")}
        className={styles.dockHead}
        compact
        // Automatic resolution feedback temporarily replaces the status description instead of adding another row.
        description={repairFeedback.message ?? status.detail}
        descriptionAriaLive="polite"
        descriptionClassName="c-truncate"
        headingId={headingId}
        title={t("preview")}
        titleExtras={(
          <Badge className={styles.dockStatus} data-tone={status.tone} variant="outline">
            {status.label}
          </Badge>
        )}
      />

      <div className={styles.dockBody} hidden={!expanded} id={contentId}>
        {expanded ? (
          <LazyGraphExplorer preview={preview} />
        ) : null}
      </div>
    </section>
  );

  const dock = expanded ? (
    <DismissableLayer
      asChild
      onDismiss={() => changeExpanded(false)}
      onPointerDownOutside={dismissAfterOutsideClick}
      onEscapeKeyDown={(event) => {
        event.preventDefault();
        changeExpanded(false, true);
      }}
      onFocusOutside={(event) => event.preventDefault()}
    >
      {content}
    </DismissableLayer>
  ) : content;

  return (
    <>
      <WorkshopPreviewFailureNotices presentMessage={preview.presentMessage} actionError={preview.actionError} registry={preview.registry} />
      {/* Preserve desktop state while suspending the hidden dock's dismissal effects. */}
      <Activity mode={desktop ? 'visible' : 'hidden'}>{dock}</Activity>
    </>
  );
}
