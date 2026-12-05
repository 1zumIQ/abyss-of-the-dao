'use client';

import { useCallback, useState } from 'react';
import useSWR from 'swr';

import type { ScriptReviewAnalysisView } from '@daoyuan/script-review/domain/analysis-view';
import { scriptReviewAttemptSettled } from '@daoyuan/script-review/domain/attempt';
import { shouldWithdrawWorkshopData, type WorkshopDataError } from '@daoyuan/workshop-client/data';

import { getScriptReviewAnalysis } from './client';
import { scriptReviewDataKeys } from './keys';

const POLL_INTERVAL_MS = 5_000;

/**
 * How many reads in a row may find a script submission without an attempt
 * before polling stops: about a minute. Admission records the first attempt
 * just after the submission commits, or never while Script Review is off.
 */
export const SCRIPT_REVIEW_ADMISSION_READS = 12;

function awaitingAdmission(view: ScriptReviewAnalysisView): boolean {
  return view.state === 'available' && view.attempt === null;
}

/**
 * Polls while the latest attempt is queued or running, and for a bounded
 * while (`admissionReads` so far) when there is no attempt yet. A settled,
 * scriptless or unreadable analysis does not advance by itself; a retry
 * reloads it.
 */
export function scriptReviewAnalysisRefreshInterval(
  view: ScriptReviewAnalysisView | undefined,
  admissionReads = 0,
): number {
  if (view?.state !== 'available') return 0;
  if (view.attempt === null) return admissionReads < SCRIPT_REVIEW_ADMISSION_READS ? POLL_INTERVAL_MS : 0;
  return scriptReviewAttemptSettled(view.attempt.status) ? 0 : POLL_INTERVAL_MS;
}

/** One submission's analysis view as the Review page loads it. */
export type ScriptReviewAnalysis = Readonly<{
  /** The last loaded view; withdrawn after an access failure. */
  view: ScriptReviewAnalysisView | null;
  error: WorkshopDataError | null;
  /** Revalidates the view, and looks for a first attempt a while again; it settles even when the GET fails. */
  reload: () => Promise<unknown>;
}>;

export function useScriptReviewAnalysis(submissionId: string): ScriptReviewAnalysis {
  // SWR schedules polling again only when this option changes, so it follows
  // the loaded view: a callback would see no view on mount and never poll.
  const [refreshInterval, setRefreshInterval] = useState(0);
  const [admissionReads, setAdmissionReads] = useState(0);
  const { data, error, mutate } = useSWR<ScriptReviewAnalysisView, WorkshopDataError>(
    scriptReviewDataKeys.analysis(submissionId),
    () => getScriptReviewAnalysis(submissionId),
    {
      refreshInterval,
      onSuccess: (view) => { setAdmissionReads((reads) => (awaitingAdmission(view) ? reads + 1 : 0)); },
    },
  );
  const interval = scriptReviewAnalysisRefreshInterval(data, admissionReads);
  if (interval !== refreshInterval) setRefreshInterval(interval);
  const reload = useCallback(() => {
    setAdmissionReads(0);
    return mutate();
  }, [mutate]);
  return {
    view: data === undefined || (error !== undefined && shouldWithdrawWorkshopData(error)) ? null : data,
    error: error ?? null,
    reload,
  };
}
