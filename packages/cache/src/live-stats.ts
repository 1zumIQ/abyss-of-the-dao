/** Public counter snapshots age from the authority read, including time in transit. */
export const LIVE_STATS_FRESHNESS_MS = 300_000;
export const LIVE_STATS_HEADROOM_MS = 4_000;

/** Callers may shorten the deadline at a calendar boundary. */
export function liveStatsTtlSeconds(freshUntilMs: number, nowMs: number): number {
  const remaining = Math.min(freshUntilMs - nowMs, LIVE_STATS_FRESHNESS_MS);
  return Math.max(0, Math.floor((remaining - LIVE_STATS_HEADROOM_MS) / 1_000));
}
