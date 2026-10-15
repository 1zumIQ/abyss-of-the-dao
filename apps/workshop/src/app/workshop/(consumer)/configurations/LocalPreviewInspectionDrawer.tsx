'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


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
  LocalPreviewGraphViewModelV1,
  LocalPreviewUnifiedDiffViewModelV1,
} from '@/modules/local-preview/ui/view-model';
import {
  WorkshopBottomDrawer,
  WorkshopBottomDrawerContent,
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
  verdict: LocalPreviewGraphViewModelV1['verdict'];
}

/**
 * The checks and adjustments drawer rests as a small handle at the viewport
 * edge. Opening it reveals diagnostics followed by the pending adjustments.
 */
export function LocalPreviewInspectionDrawer({
  diff,
  nodes,
  overlay,
  verdict,
}: LocalPreviewInspectionDrawerProps) {
  const translateCopy = useTranslations(messages);
  const { summary } = diff;
  const handleLabel = summary.hasChanges
    ? translateCopy("localpreviewinspectiondrawer.openChecksAndAdjustmentsAdjustments", { value1: String(summary.changedNodes) })
    : translateCopy("localpreviewinspectiondrawer.openChecksAndAdjustments");
  return (
    <WorkshopBottomDrawer>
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
      <WorkshopBottomDrawerContent
        aria-label={translateCopy("localpreviewinspectiondrawer.checksAndAdjustments")}
        closeLabel={translateCopy("localpreviewinspectiondrawer.closeChecksAndAdjustments")}
      >
        <WorkshopOverlayHeader>
          <WorkshopDrawerTitle>{translateCopy("localpreviewinspectiondrawer.checksAndAdjustments")}</WorkshopDrawerTitle>
          <WorkshopDrawerDescription>
            {summary.hasChanges
              ? translateCopy("localpreviewinspectiondrawer.adjustmentsEntries", { value1: String(summary.changedNodes), value2: String(summary.changedEntries) })
              : translateCopy("localpreviewinspectiondrawer.checkResultsAndYourAdjustmentsWillAppearHere")}
          </WorkshopDrawerDescription>
        </WorkshopOverlayHeader>
        <WorkshopOverlayBody>
          <LocalPreviewDiagnosticOverlay nodes={nodes} overlay={overlay} verdict={verdict} />
          <LocalPreviewUnifiedDiff diff={diff} />
        </WorkshopOverlayBody>
      </WorkshopBottomDrawerContent>
    </WorkshopBottomDrawer>
  );
}
