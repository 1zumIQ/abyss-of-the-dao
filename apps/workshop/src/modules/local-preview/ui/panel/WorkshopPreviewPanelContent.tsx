'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { type ReactNode, useId } from 'react';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';
import { WorkshopSectionHead } from '@/modules/shell/ui/WorkshopSectionHead';

import { workshopPreviewSessionStatus } from './presentation';
import { WorkshopPreviewActions } from './WorkshopPreviewActions';
import { WorkshopPreviewFullPreviewLink } from './WorkshopPreviewFullPreviewLink';
import {
  WorkshopPreviewPanelDetailsLazy,
} from './WorkshopPreviewPanelDetailsLazy';
import { useRepairFeedback } from './useRepairFeedback';
import styles from './workshop-preview-panel.module.css';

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
  const status = workshopPreviewSessionStatus(preview.state);
  const repairFeedback = useRepairFeedback();

  return (
    <section
      aria-labelledby={headingId}
      className={styles.dock}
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
              aria-label={expanded ? '收起预览' : '展开预览'}
              title={expanded ? '收起预览' : '展开预览'}
              size="icon"
              aria-controls={contentId}
              aria-expanded={expanded}
              onClick={() => onExpandedChange(!expanded)}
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
          <WorkshopPreviewPanelDetailsLazy preview={preview} />
        ) : null}
      </div>
    </section>
  );
}
