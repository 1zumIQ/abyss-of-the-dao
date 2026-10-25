'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/shell/application-messages';


import { localPreviewGraphMessages } from '@/modules/local-preview/ui/components/graph-messages';
import { ChevronUp } from 'lucide-react';

import {
  getLocalPreviewDiagnosticOverlayCopy,
  LocalPreviewDiagnosticOverlay,
} from '@/modules/local-preview/ui/components/LocalPreviewDiagnosticOverlay';
import {
  LocalPreviewUnifiedDiff,
} from '@/modules/local-preview/ui/components/LocalPreviewUnifiedDiff';
import {
  localPreviewOverlayToneV1,
  type LocalPreviewDiagnosticOverlayViewModelV1,
  type LocalPreviewGraphNodeViewModelV1,
  type LocalPreviewGraphViewModelV1,
  type LocalPreviewUnifiedDiffViewModelV1,
} from '@/modules/local-preview/view-model';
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
 * The checks and adjustments drawer rests as a verdict bar beneath the graph: it states the current check result
 * and pending adjustments, and opening it reveals diagnostics followed by the adjustments.
 */
export function LocalPreviewInspectionDrawer({
  diff,
  nodes,
  overlay,
  verdict,
}: LocalPreviewInspectionDrawerProps) {
  const translateCopy = useTranslations(messages);
  const translateGraph = useTranslations(localPreviewGraphMessages);
  const copy = getLocalPreviewDiagnosticOverlayCopy(overlay, verdict, translateGraph);
  const { summary } = diff;
  const handleLabel = summary.hasChanges
    ? translateCopy("localpreviewinspectiondrawer.openChecksAndAdjustmentsAdjustments", { value1: String(summary.changedNodes) })
    : translateCopy("localpreviewinspectiondrawer.openChecksAndAdjustments");
  return (
    <WorkshopBottomDrawer>
      <WorkshopDrawerTrigger asChild>
        <button
          aria-label={handleLabel}
          className={styles.verdictBar}
          data-tone={localPreviewOverlayToneV1(overlay, verdict)}
          type="button"
        >
          <span aria-hidden="true" className={styles.verdictBar__dot} />
          <span className={styles.verdictBar__copy}>
            <strong>{copy.title}</strong>
            <span>{copy.description}</span>
          </span>
          <span className={styles.verdictBar__meta}>
            {overlay.items.length > 0 ? (
              <span className={styles.verdictBar__count}>
                {overlay.items.length}
              </span>
            ) : null}
            {summary.hasChanges ? (
              <span className={styles.verdictBar__count} data-kind="adjustments">
                {summary.changedNodes}
              </span>
            ) : null}
            <span className={styles.verdictBar__label}>
              {translateCopy("localpreviewinspectiondrawer.checksAndAdjustments")}
            </span>
            <ChevronUp aria-hidden="true" className={styles.verdictBar__chevron} size={16} />
          </span>
        </button>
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
          <LocalPreviewDiagnosticOverlay nodes={nodes} overlay={overlay} variant="inline" verdict={verdict} />
          <LocalPreviewUnifiedDiff diff={diff} />
        </WorkshopOverlayBody>
      </WorkshopBottomDrawerContent>
    </WorkshopBottomDrawer>
  );
}
