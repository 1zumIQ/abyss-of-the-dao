'use client';

import type {
  WorkshopPreviewContextValue,
  WorkshopPreviewRepairOutcome,
} from '@/modules/local-preview/ui/session';
import {
  WorkshopPreviewFailureNotices,
} from '@/modules/local-preview/ui/session';

import { WorkshopPreviewActions } from './WorkshopPreviewActions';
import { WorkshopPreviewGraphExplorer } from './WorkshopPreviewGraphExplorer';
import { WorkshopPreviewFullPreviewLink } from './WorkshopPreviewFullPreviewLink';
import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewPanelDetailsProps {
  graphClassName?: string;
  onRepairFeedback(outcome: WorkshopPreviewRepairOutcome): void;
  preview: WorkshopPreviewContextValue;
  showFullPreviewAction: boolean;
  showPreviewActions: boolean;
}

export function WorkshopPreviewPanelDetails({
  graphClassName,
  onRepairFeedback,
  preview,
  showFullPreviewAction,
  showPreviewActions,
}: WorkshopPreviewPanelDetailsProps) {
  return (
    <>
      <WorkshopPreviewFailureNotices
        actionError={preview.actionError}
        registry={preview.registry}
      />
      <WorkshopPreviewGraphExplorer
        afterGraph={showPreviewActions ? (
          <WorkshopPreviewActions
            onRepairFeedback={onRepairFeedback}
            preview={preview}
          />
        ) : null}
        compact
        graphClassName={graphClassName}
        preview={preview}
      />
      {showFullPreviewAction ? (
        <div className={styles.mobileModalActions}>
          <p>在完整预览中查看每项调整。</p>
          <WorkshopPreviewFullPreviewLink />
        </div>
      ) : null}
    </>
  );
}
