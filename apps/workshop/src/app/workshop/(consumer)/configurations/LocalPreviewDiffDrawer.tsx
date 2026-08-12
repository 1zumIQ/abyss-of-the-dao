'use client';

import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';

import {
  LocalPreviewUnifiedDiff,
} from '@/modules/local-preview/ui/components/LocalPreviewUnifiedDiff';
import type {
  LocalPreviewUnifiedDiffViewModelV1,
} from '@/modules/local-preview/ui/view-model';
import {
  WorkshopDrawer,
  WorkshopDrawerContent,
  WorkshopDrawerDescription,
  WorkshopDrawerTitle,
  WorkshopDrawerTrigger,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@/modules/shell/ui/WorkshopOverlay';

import styles from './local-preview-workspace.module.css';

export interface LocalPreviewDiffDrawerProps {
  diff: LocalPreviewUnifiedDiffViewModelV1;
}

/** 「调整内容」底部抽屉:常态只留屏幕底部的悬浮触发按钮,打开后展示完整 diff。 */
export function LocalPreviewDiffDrawer({ diff }: LocalPreviewDiffDrawerProps) {
  const { summary } = diff;
  return (
    <WorkshopDrawer>
      <WorkshopDrawerTrigger asChild>
        <Button className={styles.diffTrigger} type="button">
          调整内容
          {summary.hasChanges ? (
            <Badge variant="secondary">{summary.changedNodes} 项调整</Badge>
          ) : null}
        </Button>
      </WorkshopDrawerTrigger>
      <WorkshopDrawerContent
        aria-label="调整内容"
        closeLabel="关闭调整内容"
        side="bottom"
      >
        <WorkshopOverlayHeader>
          <WorkshopDrawerTitle>调整内容</WorkshopDrawerTitle>
          <WorkshopDrawerDescription>
            {summary.hasChanges
              ? `${summary.changedNodes} 项调整 · ${summary.changedEntries} 个条目`
              : '调整版本或开关后,变化会显示在这里。'}
          </WorkshopDrawerDescription>
        </WorkshopOverlayHeader>
        <WorkshopOverlayBody>
          <LocalPreviewUnifiedDiff diff={diff} hideHead />
        </WorkshopOverlayBody>
      </WorkshopDrawerContent>
    </WorkshopDrawer>
  );
}
