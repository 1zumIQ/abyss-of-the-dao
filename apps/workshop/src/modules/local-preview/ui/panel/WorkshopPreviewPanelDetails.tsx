'use client';

import type {
  WorkshopPreviewContextValue,
  WorkshopPreviewRepairOutcome,
} from '@/modules/local-preview/ui/session';
import {
  WorkshopPreviewFailureNotices,
} from '@/modules/local-preview/ui/session';

import { WorkshopPreviewGraphExplorer } from './WorkshopPreviewGraphExplorer';
import { WorkshopPreviewFullPreviewLink } from './WorkshopPreviewFullPreviewLink';
import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewPanelDetailsProps {
  graphClassName?: string;
  onRepairFeedback(outcome: WorkshopPreviewRepairOutcome): void;
  preview: WorkshopPreviewContextValue;
  showFullPreviewAction: boolean;
}

export function WorkshopPreviewPanelDetails({
  graphClassName,
  onRepairFeedback,
  preview,
  showFullPreviewAction,
}: WorkshopPreviewPanelDetailsProps) {
  return (
    <>
      <WorkshopPreviewFailureNotices
        actionError={preview.actionError}
        registry={preview.registry}
      />
      <WorkshopPreviewGraphExplorer
        compact
        graphClassName={graphClassName}
        onRepairFeedback={onRepairFeedback}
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
