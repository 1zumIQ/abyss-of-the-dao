'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@/modules/local-preview/ui/messages';

import { useCallback, useEffect, useRef, useState } from 'react';

import type { WorkshopPreviewRepairOutcome } from '@/modules/local-preview/ui/session/WorkshopPreviewProvider';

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
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
    }
  }, []);
  const report = useCallback((outcome: WorkshopPreviewRepairOutcome) => {
    if (outcome === 'failed') return;
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
    }
    setOutcome(outcome);
    feedbackTimerRef.current = setTimeout(() => {
      setOutcome(null);
    }, REPAIR_FEEDBACK_MILLISECONDS);
  }, []);
  return { message: outcome === null ? null : t(repairFeedbackCopy[outcome]), report };
}
