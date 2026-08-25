'use client';

import { Button } from '@daoyuan/ui/button';
import { ChevronUp } from 'lucide-react';

import {
  LocalPreviewDiagnosticOverlay,
} from '@/modules/local-preview/ui/components/LocalPreviewDiagnosticOverlay';
import {
  LocalPreviewUnifiedDiff,
} from '@/modules/local-preview/ui/components/LocalPreviewUnifiedDiff';
import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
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

export interface LocalPreviewInspectionDrawerProps {
  diff: LocalPreviewUnifiedDiffViewModelV1;
  nodes: readonly LocalPreviewGraphNodeViewModelV1[];
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
}

/**
 * 「检查与调整」底部抽屉:常态只留贴浏览器下边缘的小箭头把手,
 * 打开后依次展示诊断卡(检查面板)与调整内容。
 */
export function LocalPreviewInspectionDrawer({
  diff,
  nodes,
  overlay,
}: LocalPreviewInspectionDrawerProps) {
  const { summary } = diff;
  const handleLabel = summary.hasChanges
    ? `打开检查与调整，${summary.changedNodes} 项调整`
    : '打开检查与调整';
  return (
    <WorkshopDrawer>
      <WorkshopDrawerTrigger asChild>
        <Button
          aria-label={handleLabel}
          className={styles.drawerHandle}
          type="button"
        >
          <ChevronUp
            aria-hidden="true"
            className={styles.drawerHandle__chevron}
            size={16}
          />
          {summary.hasChanges ? (
            <span aria-hidden="true" className={styles.drawerHandle__count}>
              {summary.changedNodes}
            </span>
          ) : null}
        </Button>
      </WorkshopDrawerTrigger>
      <WorkshopDrawerContent
        aria-label="检查与调整"
        closeLabel="关闭检查与调整"
        side="bottom"
      >
        <WorkshopOverlayHeader>
          <WorkshopDrawerTitle>检查与调整</WorkshopDrawerTitle>
          <WorkshopDrawerDescription>
            {summary.hasChanges
              ? `${summary.changedNodes} 项调整 · ${summary.changedEntries} 个条目`
              : '检查结果与本次调整会显示在这里。'}
          </WorkshopDrawerDescription>
        </WorkshopOverlayHeader>
        <WorkshopOverlayBody>
          <LocalPreviewDiagnosticOverlay nodes={nodes} overlay={overlay} />
          <LocalPreviewUnifiedDiff diff={diff} />
        </WorkshopOverlayBody>
      </WorkshopDrawerContent>
    </WorkshopDrawer>
  );
}
