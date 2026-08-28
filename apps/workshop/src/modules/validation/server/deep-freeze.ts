import 'server-only';

function freezeRecursively<Value>(value: Value, visited: WeakSet<object>): Value {
  if (typeof value !== 'object' || value === null || visited.has(value)) {
    return value;
  }
  visited.add(value);
  for (const child of Object.values(value as Readonly<Record<string, unknown>>)) {
    freezeRecursively(child, visited);
  }
  return Object.freeze(value);
}

export function deepFreeze<Value>(value: Value): Value {
  return freezeRecursively(value, new WeakSet<object>());
}

/** Clone before freezing so a malicious rule can never freeze caller-owned state. */
export function cloneAndDeepFreeze<Value>(value: Value): Value {
  return deepFreeze(structuredClone(value));
}
