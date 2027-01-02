'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { localPreviewMessages } from '@daoyuan/previewer/ui/messages';
import { configurationChecksSummary } from '@daoyuan/previewer/view-model';

import { useCallback, useState } from 'react';

import { useTimerSlot } from '@daoyuan/effect-kit/react';

import type {
  WorkshopPreviewContextValue,
  WorkshopPreviewRepairOutcome,
} from '@daoyuan/previewer/workshop/session/WorkshopPreviewSession';

const REPAIR_FEEDBACK_MILLISECONDS = 5_000;

/**
 * Transient automatic resolution feedback beside the page's own status. It clears after a short interval, when a
 * newer attempt fails, whose notification says why, and when another card replaces the one it was about.
 */
export function useRepairFeedback({ state: { baseline, projection: { graph, overlay } } }: WorkshopPreviewContextValue) {
  const t = useTranslations(localPreviewMessages);
  const [feedback, setFeedback] = useState<{ outcome: Exclude<WorkshopPreviewRepairOutcome, 'failed'>; baseline: number } | null>(null);
  const feedbackTimer = useTimerSlot();
  const report = useCallback((outcome: WorkshopPreviewRepairOutcome) => {
    if (outcome === 'failed') {
      setFeedback(null);
      return;
    }
    setFeedback({ outcome, baseline });
    feedbackTimer.arm(REPAIR_FEEDBACK_MILLISECONDS, () => {
      setFeedback(null);
    });
  }, [baseline, feedbackTimer]);
  let message: string | null = null;
  if (feedback?.baseline === baseline) {
    const remaining = configurationChecksSummary(graph, overlay).toResolve;
    message = feedback.outcome === 'unchanged' ? t('automatic_resolution_attempted_no_adjustable_content_found')
      : remaining > 0 ? t('repair.appliedRemaining', { count: remaining }) : t('adjusted_automatically');
  }
  return { message, report };
}
