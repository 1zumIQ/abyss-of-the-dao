'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { useId } from 'react';

import type { WorkshopPreviewContextValue } from '@/modules/local-preview/ui/session';

import { workshopPreviewSessionStatus } from './presentation';
import {
  WorkshopPreviewPanelDetailsLazy,
} from './WorkshopPreviewPanelDetailsLazy';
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
          <WorkshopPreviewPanelDetailsLazy
            graphClassName={styles.dockGraph}
            preview={preview}
          />
        ) : null}
      </div>
    </section>
  );
}
