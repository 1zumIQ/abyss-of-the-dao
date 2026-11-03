'use client';

/**
 * Script Review SWR keys describe resource identity only. The Workshop data
 * provider isolates each actor's cache scope, so no auth state joins them.
 */
export const scriptReviewDataKeys = Object.freeze({
  analysis: (submissionId: string) => (
    ['workshop-data', 'script-review', 'analysis', submissionId] as const
  ),
});
