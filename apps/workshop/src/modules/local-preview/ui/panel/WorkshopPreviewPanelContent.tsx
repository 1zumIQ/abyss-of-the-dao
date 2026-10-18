'use client';

import { selectMessage } from '@daoyuan/i18n/core';
import { LocalizedMessage, useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@/modules/local-preview/ui/messages';

import { DismissableLayer } from '@radix-ui/react-dismissable-layer';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { animateGridReflow } from '@daoyuan/ui/grid-reflow';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Activity, type ReactNode, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import dynamic from 'next/dynamic';

import { WorkshopPreviewFailureNotices } from '@/modules/local-preview/ui/session/WorkshopPreviewFailureNotices';
import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';
import { WorkshopSectionHead } from '@/modules/shell/ui/WorkshopSectionHead';

import { workshopPreviewSessionStatus } from './presentation';
import { WorkshopPreviewActions } from './WorkshopPreviewActions';
import { WorkshopPreviewFullPreviewLink } from './WorkshopPreviewFullPreviewLink';
import { useRepairFeedback } from './useRepairFeedback';
import styles from './workshop-preview-panel.module.css';

const WorkshopPreviewGraphExplorer = dynamic(
  () => import('./WorkshopPreviewGraphExplorer').then((module) => module.WorkshopPreviewGraphExplorer),
  { loading: () => <p role="status"><LocalizedMessage message={selectMessage(localPreviewMessages, 'loading_preview')} /></p>, ssr: false },
);

export interface WorkshopPreviewPanelContentProps {
  applyAction?: ReactNode;
  expanded: boolean;
  onExpandedChange(expanded: boolean): void;
  preview: WorkshopPreviewContextValue;
}

export function WorkshopPreviewPanelContent({
  applyAction,
  expanded,
  onExpandedChange,
  preview,
}: WorkshopPreviewPanelContentProps) {
  const t = useTranslations(localPreviewMessages);
  const headingId = useId();
  const contentId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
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

  const changeExpanded = (nextExpanded: boolean, restoreFocus = false) => {
    animateGridReflow(() => {
      flushSync(() => onExpandedChange(nextExpanded));
      if (restoreFocus) toggleRef.current?.focus({ preventScroll: true });
    });
  };

  const content = (
    <section
      aria-labelledby={headingId}
      // The dock joins the site entrance as its last, separate participant.
      className={`${styles.dock} c-app-entrance__panel`}
      data-expanded={expanded}
      role="region"
    >
      <WorkshopSectionHead
        actions={
          <>
            <WorkshopPreviewActions
              applyAction={applyAction}
              bare
              onRepairFeedback={repairFeedback.report}
              preview={preview}
            />
            <WorkshopPreviewFullPreviewLink />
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
          <WorkshopPreviewGraphExplorer preview={preview} />
        ) : null}
      </div>
    </section>
  );

  const dock = expanded ? (
    <DismissableLayer
      asChild
      onDismiss={() => changeExpanded(false)}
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
      <WorkshopPreviewFailureNotices actionError={preview.actionError} registry={preview.registry} />
      {/* Preserve desktop state while suspending the hidden dock's dismissal effects. */}
      <Activity mode={desktop ? 'visible' : 'hidden'}>{dock}</Activity>
    </>
  );
}
