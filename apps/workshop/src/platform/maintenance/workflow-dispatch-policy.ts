/**
 * Shared liveness budget for handing committed Workshop work to a workflow
 * provider. Request fast paths and scheduled recovery both consume this policy.
 */
export const WORKSHOP_WORKFLOW_DISPATCH_WAKE_INTERVAL_SECONDS = 60;
export const WORKSHOP_WORKFLOW_DISPATCH_LEASE_SECONDS = 30;
export const WORKSHOP_WORKFLOW_PROVIDER_TIMEOUT_SECONDS = 20;
export const WORKSHOP_WORKFLOW_DISPATCH_STALE_SECONDS = 120;
export const WORKSHOP_WORKFLOW_DISPATCH_BATCH_SIZE = 25;
export const WORKSHOP_WORKFLOW_DISPATCH_CONCURRENCY = 5;
export const WORKSHOP_VALIDATION_DISPATCH_MAX_BACKOFF_SECONDS = 30;
export const WORKSHOP_PUBLICATION_DISPATCH_MAX_BACKOFF_SECONDS = 15 * 60;

export const workshopWorkflowDispatchRecoveryWakeCount = (
  deadlineSeconds: number,
): number => Math.floor(
  deadlineSeconds / WORKSHOP_WORKFLOW_DISPATCH_WAKE_INTERVAL_SECONDS,
);

export function workshopWorkflowDispatchBackoffSeconds(
  attemptCount: number,
  maximumSeconds: number,
  random: () => number = Math.random,
): number {
  const boundedAttempt = Math.max(1, Math.min(attemptCount, 30));
  const exponential = Math.min(maximumSeconds, 2 ** Math.min(boundedAttempt - 1, 10));
  const jitter = 0.75 + Math.min(1, Math.max(0, random())) * 0.5;
  return Math.max(1, Math.min(maximumSeconds, Math.round(exponential * jitter)));
}
