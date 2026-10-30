'use client';

import { useCallback, useState } from 'react';
import useSWR from 'swr';

import type { ScriptReviewAnalysisView } from '@daoyuan/script-review/domain/analysis-view';
import { scriptReviewAttemptSettled } from '@daoyuan/script-review/domain/attempt';
import { shouldWithdrawWorkshopData, type WorkshopDataError } from '@daoyuan/workshop-client/data';

import { getScriptReviewAnalysis } from './client';
import { scriptReviewDataKeys } from './keys';

/**
 * Polls while the latest attempt is queued or running. A settled, scriptless
 * or unreadable analysis, or one with no attempt yet, does not advance by
 * itself; a retry reloads it.
 */
export function scriptReviewAnalysisRefreshInterval(view: ScriptReviewAnalysisView | undefined): number {
  return view?.state === 'available' && view.attempt !== null && !scriptReviewAttemptSettled(view.attempt.status)
    ? 5_000
    : 0;
}

/** One submission's analysis view as the Review page loads it. */
export type ScriptReviewAnalysis = Readonly<{
  /** The last loaded view; withdrawn after an access failure. */
  view: ScriptReviewAnalysisView | null;
  error: WorkshopDataError | null;
  /** Revalidates the view; it settles even when the GET fails. */
  reload: () => Promise<unknown>;
}>;

export function useScriptReviewAnalysis(submissionId: string): ScriptReviewAnalysis {
  // SWR schedules polling again only when this option changes, so it follows
  // the loaded view: a callback would see no view on mount and never poll.
  const [refreshInterval, setRefreshInterval] = useState(0);
  const { data, error, mutate } = useSWR<ScriptReviewAnalysisView, WorkshopDataError>(
    scriptReviewDataKeys.analysis(submissionId),
    () => getScriptReviewAnalysis(submissionId),
    { refreshInterval },
  );
  const interval = scriptReviewAnalysisRefreshInterval(data);
  if (interval !== refreshInterval) setRefreshInterval(interval);
  const reload = useCallback(() => mutate(), [mutate]);
  return {
    view: data === undefined || (error !== undefined && shouldWithdrawWorkshopData(error)) ? null : data,
    error: error ?? null,
    reload,
  };
}
