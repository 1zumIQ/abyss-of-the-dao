'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import Link from 'next/link';
import { useId } from 'react';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

import { workshopPreviewSessionStatus } from './presentation';
import { WorkshopPreviewGraphExplorer } from './WorkshopPreviewGraphExplorer';
import { WorkshopPreviewNotice } from './WorkshopPreviewNotice';
import styles from './workshop-preview-panel.module.css';

export interface WorkshopPreviewPanelContentProps {
  expanded: boolean;
  onExpandedChange(expanded: boolean): void;
  preview: WorkshopPreviewContextValue;
}

export function WorkshopPreviewPanelContent({
  expanded,
  onExpandedChange,
  preview,
}: WorkshopPreviewPanelContentProps) {
  const headingId = useId();
  const contentId = useId();
  const status = workshopPreviewSessionStatus(preview.state);

  return (
    <section
      aria-labelledby={headingId}
      className={styles.dock}
      data-expanded={expanded}
      role="region"
    >
      <div className={styles.dockHead}>
        <div className={styles.dockTitle}>
          <div className={styles.dockTitleLine}>
            <h2 id={headingId}>预览</h2>
            <Badge variant="outline">{status.label}</Badge>
          </div>
          <p aria-live="polite">{status.detail}</p>
        </div>
        <Button
          aria-controls={contentId}
          aria-expanded={expanded}
          onClick={() => onExpandedChange(!expanded)}
          type="button"
          variant="outline"
        >
          {expanded ? '收起预览' : '展开预览'}
        </Button>
      </div>

      <div className={styles.dockBody} hidden={!expanded} id={contentId}>
        {expanded ? (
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
              graphClassName={styles.dockGraph}
              preview={preview}
            />
            <div className={styles.dockActions}>
              <p>在完整预览中查看每项调整。</p>
              <Button asChild variant="outline">
                <Link href="/workshop/configurations">查看完整预览</Link>
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </section>
  );
}
