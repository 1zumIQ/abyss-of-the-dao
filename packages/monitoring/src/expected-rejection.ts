// The producer and tracer can be loaded through different module graphs in one isolate.
const key = Symbol.for('daoyuan.monitoring.expected-rejections');
const globals = globalThis as typeof globalThis & { [key]?: WeakSet<object> };
const expectedRejections = globals[key] ??= new WeakSet<object>();

/** Mark the error (or persistence result converted to it) without changing its observable shape. */
export function markExpectedRejection<T extends object>(rejection: T): T {
  expectedRejections.add(rejection);
  return rejection;
}

export function isExpectedRejection(error: unknown): boolean {
  return typeof error === 'object' && error !== null && expectedRejections.has(error);
}
