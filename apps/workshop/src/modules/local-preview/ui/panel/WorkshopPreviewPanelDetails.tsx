'use client';

import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';

import type {
  WorkshopPreviewContextValue,
  WorkshopPreviewRepairOutcome,
} from '@/modules/local-preview/ui/session';
import { WorkshopNotice } from '@/modules/shell/ui/WorkshopNotice';

import { WorkshopPreviewGraphExplorer } from './WorkshopPreviewGraphExplorer';
import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewPanelDetailsProps {
  graphClassName: string;
  onRepairFeedback(outcome: WorkshopPreviewRepairOutcome): void;
  preview: WorkshopPreviewContextValue;
}

export function WorkshopPreviewPanelDetails({
  graphClassName,
  onRepairFeedback,
  preview,
}: WorkshopPreviewPanelDetailsProps) {
  return (
    <>
      {preview.error ? (
        <WorkshopNotice role="alert" tone="warning">
          {preview.error.message}
        </WorkshopNotice>
      ) : null}
      <WorkshopPreviewGraphExplorer
        compact
        graphClassName={graphClassName}
        onRepairFeedback={onRepairFeedback}
        preview={preview}
      />
      <div className={styles.dockActions}>
        <p>在完整预览中查看每项调整。</p>
        <Button asChild variant="outline">
          <Link href="/workshop/configurations">查看完整预览</Link>
        </Button>
      </div>
    </>
  );
}
