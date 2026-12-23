/** A failure repeats for every request while its cause lasts, so an isolate records it once per window. */
const WINDOW_MS = 30_000;
/** Keys are fixed labels, so an owner has far fewer. */
const MAX_KEYS = 128;

export type RepeatedFailures<Reference> = (
  key: string,
  /** Writes the record. It is given how many identical failures were answered without one since the last. */
  record: (suppressedRecords: number) => Reference,
) => Reference;

/**
 * Records each distinct failure at most once per window and answers what the
 * record that stands for it returned, such as its failure ID.
 */
export function createRepeatedFailures<Reference>(
  monotonicNow: () => number = () => performance.now(),
): RepeatedFailures<Reference> {
  const recorded = new Map<string, { readonly until: number; readonly reference: Reference; suppressed: number }>();
  return (key, record) => {
    const now = monotonicNow();
    const last = recorded.get(key);
    if (last !== undefined && now < last.until) {
      last.suppressed += 1;
      return last.reference;
    }
    const reference = record(last?.suppressed ?? 0);
    recorded.delete(key);
    recorded.set(key, { until: now + WINDOW_MS, reference, suppressed: 0 });
    if (recorded.size > MAX_KEYS) recorded.delete(recorded.keys().next().value!);
    return reference;
  };
}
