export type TimeoutScheduler = (
  callback: () => void,
  delayMilliseconds: number,
) => ReturnType<typeof setTimeout>;

export type TimeoutCanceller = (
  handle: ReturnType<typeof setTimeout>,
) => void;

export const scheduleGlobalTimeout: TimeoutScheduler = (
  callback,
  delayMilliseconds,
) => globalThis.setTimeout(callback, delayMilliseconds);

export const cancelGlobalTimeout: TimeoutCanceller = (handle) => {
  globalThis.clearTimeout(handle);
};
