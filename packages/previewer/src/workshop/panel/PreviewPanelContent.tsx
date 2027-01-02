'use client';

import type { ConfigurationViewRequest } from '@daoyuan/previewer/ui/components/ConfigurationWorkbench';
import type { ConfigurationSurface } from '@daoyuan/previewer/view-model';
import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage, useTranslations } from '@daoyuan/i18n/react';
import { fieldHandlesEscape } from '@daoyuan/previewer/ui/field-escape';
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

import { hasPreviewAdjustments, workshopPreviewSessionStatus } from './presentation';
import { FullPreviewLink } from './FullPreviewLink';
import { useTavernStatus } from './tavern-status';
import { useRepairFeedback } from './useRepairFeedback';
import styles from './workshop-preview-panel.module.css';

// The command bar's pieces and the workbench are configuration UI: they load with the dock, not the page.
const LazyDockCommands = dynamic(
  () => import('./PreviewDockCommands').then((module) => module.PreviewDockCommands),
  { ssr: false },
);

const LazyDockWorkbench = dynamic(
  () => import('./PreviewDockWorkbench').then((module) => module.PreviewDockWorkbench),
  {
    loading: () => (
      <p className={styles.dockLoading} role="status">
        <LocalizedMessage message={selectMessage(localPreviewMessages, 'loading_preview')} />
      </p>
    ),
    ssr: false,
  },
);

const TOAST_VIEWPORT_BOTTOM_PROPERTY = '--toast-viewport-bottom';

export interface PreviewPanelContentProps {
  /** Tavern's save step, after the adjustment actions as the command bar's page task. */
  applyAction?: ReactNode;
  expanded: boolean;
  onExpandedChange(expanded: boolean): void;
  preview: WorkshopPreviewContextValue;
  /** Where the card comes from: a file read on the configuration page, or Tavern's open character. */
  surface?: ConfigurationSurface;
  /** What the workbench is asked to show: by the verdict pill, or by a notification outside the dock. */
  viewRequest: ConfigurationViewRequest | null;
  onViewRequest(request: ConfigurationViewRequest): void;
}

export function PreviewPanelContent({
  applyAction,
  expanded,
  onExpandedChange,
  preview,
  surface = 'file',
  viewRequest,
  onViewRequest,
}: PreviewPanelContentProps) {
  const t = useTranslations(localPreviewMessages);
  const headingId = useId();
  const contentId = useId();
  // State, not a ref: the Activity boundary around the dock hydrates after this component's first effects, so the
  // effect that measures the dock has to run again once the element is there.
  const [dock, setDock] = useState<HTMLElement | null>(null);
  const toggleRef = useRef<HTMLButtonElement>(null);
  const outsidePointerRef = useRef<AbortController | null>(null);
  const status = workshopPreviewSessionStatus(preview.state, t);
  const repairFeedback = useRepairFeedback(preview);
  const tavern = useTavernStatus(preview);
  const source = surface === 'tavern' && tavern.outdated ? `${tavern.title} · ${tavern.detail}` : null;
  // Keep the server-rendered desktop shell; CSS already hides it on mobile. Null until the viewport is measured.
  const [mobileViewport, setMobileViewport] = useState<boolean | null>(null);
  const desktop = mobileViewport !== true;

  useEffect(() => {
    const mobile = window.matchMedia('(max-width: 40rem)');
    const updateViewport = () => setMobileViewport(mobile.matches);
    updateViewport();
    mobile.addEventListener('change', updateViewport);
    return () => mobile.removeEventListener('change', updateViewport);
  }, []);

  useLayoutEffect(() => {
    if (!dock || !desktop || expanded) return;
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
    // The dock slides in from below the viewport, which resizes nothing: measure again where it comes to rest.
    dock.addEventListener('animationend', scheduleUpdate);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      dock.removeEventListener('animationend', scheduleUpdate);
      window.removeEventListener('scroll', scheduleUpdate);
      window.removeEventListener('resize', scheduleUpdate);
      root.style.removeProperty(TOAST_VIEWPORT_BOTTOM_PROPERTY);
    };
  }, [desktop, dock, expanded]);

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
      ref={setDock}
      aria-labelledby={headingId}
      // The dock joins the site entrance as its last, separate participant.
      className={`${styles.dock} c-app-entrance__panel`}
      // Expanded, the frame's own width sets the command bar pieces' narrow layout; the workbench reads its own.
      data-configuration-frame={expanded || undefined}
      data-expanded={expanded}
      role="region"
    >
      <SectionHead
        actions={
          <>
            {/* The command bar loads only when it has something to draw. Phones hide the dock, and its hidden Activity
                still renders: there it waits for the viewport to be measured as desktop, never loading on a phone. */}
            {mobileViewport === false && (expanded || applyAction || hasPreviewAdjustments(preview.state)) ? (
              <LazyDockCommands
                applyAction={applyAction}
                expanded={expanded}
                onOpenChecks={() => onViewRequest({ view: 'checks' })}
                onRepairFeedback={repairFeedback.report}
                preview={preview}
                surface={surface}
              />
            ) : null}
            <div className={styles.dockControls}>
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
            </div>
          </>
        }
        actionsLabel={t("preview_actions")}
        className={styles.dockHead}
        compact
        // Collapsed, the status badge and line carry the verdict; a card that is no longer current and auto-resolve's
        // brief feedback replace the line. Expanded, the command bar's verdict pill carries the verdict alone and the
        // other two take the bar's setup place beside the title, as a polite live region that stays mounted.
        description={expanded ? undefined : repairFeedback.message ?? source ?? status.detail}
        descriptionAriaLive="polite"
        descriptionClassName="c-truncate"
        headingId={headingId}
        title={t("preview")}
        titleExtras={expanded ? (
          <span aria-live="polite" className={styles.dockFeedback} role="status">{repairFeedback.message ?? source}</span>
        ) : (
          <Badge className={styles.dockStatus} data-tone={status.tone} variant="outline">
            {status.label}
          </Badge>
        )}
      />

      <div className={styles.dockBody} hidden={!expanded} id={contentId}>
        {expanded ? (
          <LazyDockWorkbench
            onRepairFeedback={repairFeedback.report}
            preview={preview}
            surface={surface}
            viewRequest={viewRequest}
          />
        ) : null}
      </div>
    </section>
  );

  const dismissable = expanded ? (
    <DismissableLayer
      asChild
      onDismiss={() => changeExpanded(false)}
      onPointerDownOutside={dismissAfterOutsideClick}
      onEscapeKeyDown={(event) => {
        event.preventDefault();
        if (fieldHandlesEscape(event)) return;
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
      <Activity mode={desktop ? 'visible' : 'hidden'}>{dismissable}</Activity>
    </>
  );
}
