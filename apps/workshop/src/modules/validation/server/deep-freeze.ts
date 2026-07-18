import 'server-only';

function deepFreeze<Value>(value: Value, visited: WeakSet<object>): Value {
  if (typeof value !== 'object' || value === null || visited.has(value)) {
    return value;
  }
  visited.add(value);
  for (const child of Object.values(value as Readonly<Record<string, unknown>>)) {
    deepFreeze(child, visited);
  }
  return Object.freeze(value);
}

/** Clone before freezing so a malicious rule can never freeze caller-owned state. */
export function cloneAndDeepFreeze<Value>(value: Value): Value {
  return deepFreeze(structuredClone(value), new WeakSet<object>());
}
