'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';

import { useCallback, useState } from 'react';

import { useTimerSlot } from '@daoyuan/effect-kit/react';

import type { WorkshopPreviewRepairOutcome } from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

const REPAIR_FEEDBACK_MILLISECONDS = 5_000;

const repairFeedbackCopy: Readonly<Record<
  Exclude<WorkshopPreviewRepairOutcome, 'failed'>,
  keyof typeof localPreviewMessages.en
>> = {
  applied: "adjusted_automatically",
  unchanged: "automatic_resolution_attempted_no_adjustable_content_found",
};

/**
 * Transient automatic resolution feedback uses the existing workspace or dock status description row and clears
 * after a short interval. It never appears in the button row or extends the layout. Failures use the existing
 * error banner.
 */
export function useRepairFeedback() {
  const t = useTranslations(localPreviewMessages);
  const [outcome, setOutcome] = useState<Exclude<WorkshopPreviewRepairOutcome, "failed"> | null>(null);
  const feedbackTimer = useTimerSlot();
  const report = useCallback((outcome: WorkshopPreviewRepairOutcome) => {
    if (outcome === 'failed') return;
    setOutcome(outcome);
    feedbackTimer.arm(REPAIR_FEEDBACK_MILLISECONDS, () => {
      setOutcome(null);
    });
  }, [feedbackTimer]);
  return { message: outcome === null ? null : t(repairFeedbackCopy[outcome]), report };
}
