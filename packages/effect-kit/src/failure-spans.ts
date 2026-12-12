/**
 * The span names an error left Effect with. This module imports nothing, so a
 * reporter in an entry that must not load Effect can still read them.
 */
const spansSymbol = Symbol.for('daoyuan.effect-kit.failure-spans');
type SpansGlobal = typeof globalThis & { [spansSymbol]?: WeakMap<object, readonly string[]> };

function recordedSpans(): WeakMap<object, readonly string[]> {
  return (globalThis as SpansGlobal)[spansSymbol] ??= new WeakMap();
}

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/** Keeps the span names with an error that leaves Effect through a Promise boundary. */
export function recordFailureSpans(error: unknown, spans: readonly string[]): void {
  if (!isObject(error) || spans.length === 0 || recordedSpans().has(error)) return;
  recordedSpans().set(error, Object.freeze([...spans]));
}

/**
 * The span names an error left Effect with, innermost first, or an empty list.
 * A reporter names the failed stage from the first and the operation from the last.
 */
export function readFailureSpans(error: unknown): readonly string[] {
  return (isObject(error) ? recordedSpans().get(error) : undefined) ?? [];
}
