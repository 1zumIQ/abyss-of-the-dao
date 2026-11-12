'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/app/workshop/_lib/application-messages';


import { localPreviewGraphMessages } from '@daoyuan/previewer/ui/graph-messages';
import { ChevronUp } from 'lucide-react';

import {
  getLocalPreviewDiagnosticOverlayCopy,
  LocalPreviewDiagnosticOverlay,
} from '@daoyuan/previewer/ui/components/LocalPreviewDiagnosticOverlay';
import {
  LocalPreviewUnifiedDiff,
} from '@daoyuan/previewer/ui/components/LocalPreviewUnifiedDiff';
import {
  localPreviewOverlayToneV1,
  type LocalPreviewDiagnosticOverlayViewModelV1,
  type LocalPreviewGraphViewModelV1,
  type LocalPreviewUnifiedDiffViewModelV1,
} from '@daoyuan/previewer/view-model';
import {
  WorkshopBottomDrawer,
  WorkshopBottomDrawerContent,
  WorkshopBottomDrawerDescription,
  WorkshopBottomDrawerTitle,
  WorkshopBottomDrawerTrigger,
  WorkshopOverlayBody,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';

import styles from './local-preview-workspace.module.css';

export interface LocalPreviewInspectionDrawerProps {
  diff: LocalPreviewUnifiedDiffViewModelV1;
  graph: LocalPreviewGraphViewModelV1;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
}

/**
 * The checks and adjustments drawer rests as a verdict bar beneath the graph: it states the current check result
 * and pending adjustments, and opening it reveals diagnostics followed by the adjustments.
 */
export function LocalPreviewInspectionDrawer({
  diff,
  graph,
  overlay,
}: LocalPreviewInspectionDrawerProps) {
  const translateCopy = useTranslations(messages);
  const { verdict } = graph;
  const translateGraph = useTranslations(localPreviewGraphMessages);
  const copy = getLocalPreviewDiagnosticOverlayCopy(overlay, verdict, translateGraph);
  const { summary } = diff;
  const handleLabel = summary.hasChanges
    ? translateCopy("localpreviewinspectiondrawer.openChecksAndAdjustmentsAdjustments", { value1: String(summary.changedNodes) })
    : translateCopy("localpreviewinspectiondrawer.openChecksAndAdjustments");
  return (
    <WorkshopBottomDrawer>
      <WorkshopBottomDrawerTrigger asChild>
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
      </WorkshopBottomDrawerTrigger>
      <WorkshopBottomDrawerContent
        aria-label={translateCopy("localpreviewinspectiondrawer.checksAndAdjustments")}
        closeLabel={translateCopy("localpreviewinspectiondrawer.closeChecksAndAdjustments")}
      >
        <WorkshopOverlayHeader>
          <WorkshopBottomDrawerTitle>{translateCopy("localpreviewinspectiondrawer.checksAndAdjustments")}</WorkshopBottomDrawerTitle>
          <WorkshopBottomDrawerDescription>
            {summary.hasChanges
              ? translateCopy("localpreviewinspectiondrawer.adjustmentsEntries", { value1: String(summary.changedNodes), value2: String(summary.changedEntries) })
              : translateCopy("localpreviewinspectiondrawer.checkResultsAndYourAdjustmentsWillAppearHere")}
          </WorkshopBottomDrawerDescription>
        </WorkshopOverlayHeader>
        <WorkshopOverlayBody>
          <LocalPreviewDiagnosticOverlay graph={graph} overlay={overlay} variant="inline" />
          <LocalPreviewUnifiedDiff diff={diff} />
        </WorkshopOverlayBody>
      </WorkshopBottomDrawerContent>
    </WorkshopBottomDrawer>
  );
}
