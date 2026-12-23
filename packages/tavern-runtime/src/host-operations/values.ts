/** A plain host object read field by field; arrays are not records. */
export function isHostRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** One property of a foreign value; a throwing getter reads as absent. */
export function readProperty(value: unknown, key: string): unknown {
  try {
    return typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;
  } catch {
    // As documented: a value that refuses the read has no such property.
    return undefined;
  }
}
