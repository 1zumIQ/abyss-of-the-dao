/** Read-only view of nested data records, tuples and arrays. */
export type ReadonlyData<T> = T extends object
  ? { readonly [Key in keyof T]: ReadonlyData<T[Key]> }
  : T;

function needsFreezing(value: unknown): value is object {
  return value !== null && typeof value === 'object' && !Object.isFrozen(value) && !ArrayBuffer.isView(value);
}

/** Freeze reachable enumerable data. Frozen objects and binary views are terminal. */
export function deepFreeze<Value>(value: Value): Value {
  if (!needsFreezing(value)) return value;
  const pending: object[] = [value];
  Object.freeze(value);
  while (pending.length > 0) {
    const current = pending.pop()!;
    for (const child of Object.values(current as Record<string, unknown>)) {
      if (needsFreezing(child)) {
        Object.freeze(child);
        pending.push(child);
      }
    }
  }
  return value;
}
