/**
 * The injected timer pair that consumer sessions accepted before they took an
 * Effect runner. It survives only as the type of their deprecated
 * `scheduleTimeout` and `cancelTimeout` options; new callers pass a runner.
 */
export type TimeoutScheduler = (
  callback: () => void,
  delayMilliseconds: number,
) => ReturnType<typeof setTimeout>;

export type TimeoutCanceller = (
  handle: ReturnType<typeof setTimeout>,
) => void;
