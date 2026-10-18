export const VALIDATION_POLL_INITIAL_DELAY_MS = 1_500;
export const VALIDATION_POLL_BACKOFF_FACTOR = 1.5;
export const VALIDATION_POLL_MAX_DELAY_MS = 6_000;
export const VALIDATION_POLL_MAX_ERRORS = 3;

/** Delay before poll attempt, with attempt zero starting at 1.5 seconds. */
export function validationPollDelay(attempt: number): number {
  const scaled = VALIDATION_POLL_INITIAL_DELAY_MS
    * VALIDATION_POLL_BACKOFF_FACTOR ** Math.max(0, attempt);
  return Math.min(Math.round(scaled), VALIDATION_POLL_MAX_DELAY_MS);
}
