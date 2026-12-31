/** Bounded facts of what a surface goes on without: fixed reasons, counts and kinds, never names or content. */
type DegradationFacts = Readonly<{ reason: string }> & Readonly<Record<string, unknown>>;

export type DegradationNotices = Readonly<{
  /** Records what `topic` now lacks, or null when nothing. True when it lacks something it did not lack before. */
  changed(topic: string, facts: DegradationFacts | null): boolean;
  /** Writes one Console warning for each change of `facts`. */
  warn(topic: string, message: string, facts: DegradationFacts): void;
}>;

/**
 * The content runtime reads again on every chat and World Info change, and
 * the character pool on every generation. A surface that goes on with less
 * says so once, not on every read, and again when the reason changes.
 */
export function createDegradationNotices(): DegradationNotices {
  const current = new Map<string, string>();
  const changed = (topic: string, facts: DegradationFacts | null): boolean => {
    if (facts === null) {
      current.delete(topic);
      return false;
    }
    const key = JSON.stringify(facts);
    if (current.get(topic) === key) return false;
    current.set(topic, key);
    return true;
  };
  return Object.freeze({
    changed,
    warn: (topic: string, message: string, facts: DegradationFacts) => {
      if (changed(topic, facts)) console.warn(`[DaoYuan Workshop] ${message}`, facts);
    },
  });
}
