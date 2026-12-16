/**
 * Roots and descendants this module has deep-frozen. Membership is permanent:
 * a frozen object cannot gain unfrozen children, so a shared subtree that was
 * already frozen here (actual state, undo history) is not traversed again.
 */
const deeplyFrozenLocalPreviewValues = new WeakSet<object>();

/** Deep-freezes JSON-like local preview projections without retaining raw input. */
export function deepFreezeLocalPreviewValue<Value>(value: Value): Readonly<Value> {
  if (typeof value !== 'object' || value === null) return value;
  const pending: object[] = [value];
  while (pending.length > 0) {
    const current = pending.pop()!;
    if (deeplyFrozenLocalPreviewValues.has(current)) continue;
    deeplyFrozenLocalPreviewValues.add(current);
    for (const nested of Object.values(
      current as Readonly<Record<string, unknown>>,
    )) {
      if (
        typeof nested === 'object'
        && nested !== null
        && !ArrayBuffer.isView(nested)
        && !deeplyFrozenLocalPreviewValues.has(nested)
      ) {
        pending.push(nested);
      }
    }
    Object.freeze(current);
  }
  return value;
}
