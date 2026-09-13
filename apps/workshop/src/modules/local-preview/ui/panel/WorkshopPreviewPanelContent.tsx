'use client';

import { DismissableLayer } from '@radix-ui/react-dismissable-layer';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { animateGridReflow } from '@daoyuan/ui/grid-reflow';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { type ReactNode, useId, useRef } from 'react';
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
  { loading: () => <p role="status">正在加载预览…</p>, ssr: false },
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
  const headingId = useId();
  const contentId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const status = workshopPreviewSessionStatus(preview.state);
  const repairFeedback = useRepairFeedback();

  const changeExpanded = (nextExpanded: boolean, restoreFocus = false) => {
    animateGridReflow(() => {
      flushSync(() => onExpandedChange(nextExpanded));
      if (restoreFocus) toggleRef.current?.focus({ preventScroll: true });
    });
  };

  const content = (
    <section
      aria-labelledby={headingId}
      className={styles.dock}
      data-expanded={expanded}
      role="region"
    >
      <WorkshopPreviewFailureNotices actionError={preview.actionError} registry={preview.registry} />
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
              aria-label={expanded ? '收起预览' : '展开预览'}
              title={expanded ? '收起预览' : '展开预览'}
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
        actionsLabel="预览操作"
        className={styles.dockHead}
        compact
        // 描述行时分复用:自动处理反馈短暂替换检查结论,不叠加也不增高。
        description={repairFeedback.message ?? status.detail}
        descriptionAriaLive="polite"
        descriptionClassName="c-truncate"
        headingId={headingId}
        title="预览"
        titleExtras={<Badge variant="outline">{status.label}</Badge>}
      />

      <div className={styles.dockBody} hidden={!expanded} id={contentId}>
        {expanded ? (
          <WorkshopPreviewGraphExplorer compact preview={preview} />
        ) : null}
      </div>
    </section>
  );

  return expanded ? (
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
}
