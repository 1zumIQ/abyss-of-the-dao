'use client';

import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

import { WorkshopPreviewGraphExplorer } from './WorkshopPreviewGraphExplorer';
import { WorkshopPreviewNotice } from './WorkshopPreviewNotice';
import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewPanelDetailsProps {
  graphClassName: string;
  preview: WorkshopPreviewContextValue;
}

export function WorkshopPreviewPanelDetails({
  graphClassName,
  preview,
}: WorkshopPreviewPanelDetailsProps) {
  return (
    <>
      {preview.registrySnapshotSource === 'last-known-good' ? (
        <WorkshopPreviewNotice role="status">
          暂时无法检查更新，正在使用上次成功读取的内容。
        </WorkshopPreviewNotice>
      ) : null}
      {preview.error ? (
        <WorkshopPreviewNotice role="alert" tone="warning">
          {preview.error.message}
        </WorkshopPreviewNotice>
      ) : null}
      <WorkshopPreviewGraphExplorer
        compact
        graphClassName={graphClassName}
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
