import 'server-only';

import { isFrameworkControlFlow, traceOperation } from '@daoyuan/monitoring/tracing';

export type FailurePhase = Readonly<{ phase: string; durationMs: number }>;

type RecordedPhase = Readonly<{ diagnostic: FailurePhase; origin: object }>;
const phaseSymbol = Symbol.for('daoyuan.monitoring.failure-phase');
type PhaseGlobal = typeof globalThis & { [phaseSymbol]?: WeakMap<object, RecordedPhase> };
const MAX_CAUSE_DEPTH = 5;

function phases(): WeakMap<object, RecordedPhase> {
  return (globalThis as PhaseGlobal)[phaseSymbol] ??= new WeakMap();
}

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

function errorChain(error: unknown): readonly object[] {
  const chain: object[] = [];
  let current = error;
  while (isObject(current) && chain.length < MAX_CAUSE_DEPTH && !chain.includes(current)) {
    chain.push(current);
    try {
      const property = Object.getOwnPropertyDescriptor(current, 'cause');
      current = property !== undefined && 'value' in property ? property.value : undefined;
    } catch {
      break;
    }
  }
  return chain;
}

function recordedPhase(error: unknown): RecordedPhase | undefined {
  const metadata = phases();
  for (const cause of errorChain(error)) {
    const recorded = metadata.get(cause);
    if (recorded !== undefined) return recorded;
  }
}

/** Only the fixed caller-owned phase and elapsed time are exposed as diagnostics. */
export function readFailurePhase(error: unknown): FailurePhase | undefined {
  return recordedPhase(error)?.diagnostic;
}

/** Let application classifiers inspect the original failure after an error mapping. */
export function readFailureErrorChain(error: unknown): readonly object[] {
  return errorChain(recordedPhase(error)?.origin ?? error);
}

export function recordFailurePhase(error: unknown, phase: string, durationMs: number): void {
  if (!isObject(error) || recordedPhase(error) !== undefined || isFrameworkControlFlow(error)) return;
  phases().set(error, {
    origin: error,
    diagnostic: Object.freeze({
      phase,
      durationMs: Math.min(Number.MAX_SAFE_INTEGER,
        Number.isFinite(durationMs) ? Math.max(0, Math.round(durationMs)) : 0),
    }),
  });
}

/** Preserve the first/deepest phase and its error origin across owner mappings. */
export function transferFailurePhase(source: unknown, target: unknown): void {
  if (!isObject(target) || recordedPhase(target) !== undefined) return;
  const recorded = recordedPhase(source);
  if (recorded !== undefined) phases().set(target, recorded);
}

export async function runFailurePhase<Result>(
  phase: string,
  operation: () => Result | Promise<Result>,
): Promise<Result> {
  return traceOperation(phase, async () => {
    const startedAt = performance.now();
    try {
      return await operation();
    } catch (error) {
      recordFailurePhase(error, phase, performance.now() - startedAt);
      throw error;
    }
  });
}

export function runFailurePhaseSync<Result>(
  phase: string,
  operation: () => Result,
): Result {
  const startedAt = performance.now();
  try {
    return operation();
  } catch (error) {
    recordFailurePhase(error, phase, performance.now() - startedAt);
    throw error;
  }
}

/**
 * Runtime facts safe for any log: a fixed error type label and the documented
 * Workers/Durable Object exception flags. Messages, stacks and other properties
 * are never read. Classification remains with the owning application.
 */
export type RuntimeFailureFacts = Readonly<{
  errorType: RuntimeErrorType;
  retryable?: boolean;
  overloaded?: boolean;
  remote?: boolean;
}>;

const RUNTIME_ERROR_TYPES = [
  'AbortError',
  'TimeoutError',
  'NetworkError',
  'TypeError',
  'RangeError',
  'SyntaxError',
  'ZodError',
  'Error',
] as const;
type RuntimeErrorType = typeof RUNTIME_ERROR_TYPES[number] | 'other' | 'non_error';

function ownBoolean(error: object, key: string): boolean | undefined {
  const value: unknown = Object.getOwnPropertyDescriptor(error, key)?.value;
  return typeof value === 'boolean' ? value : undefined;
}

/** Reads `name` without invoking user getters; DOMException exposes a native one. */
function errorName(error: object): unknown {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) return error.name;
  for (let target: object | null = error; target !== null; target = Object.getPrototypeOf(target) as object | null) {
    const property = Object.getOwnPropertyDescriptor(target, 'name');
    if (property !== undefined) return 'value' in property ? property.value as unknown : undefined;
  }
}

function errorType(error: object): RuntimeErrorType {
  const name = errorName(error);
  return typeof name === 'string' && (RUNTIME_ERROR_TYPES as readonly string[]).includes(name)
    ? name as RuntimeErrorType
    : 'other';
}

/** Reads the original failure, following owner mappings and causes. */
export function readRuntimeFailureFacts(error: unknown): RuntimeFailureFacts {
  try {
    const chain = readFailureErrorChain(error);
    if (chain.length === 0) return { errorType: 'non_error' };
    const origin = chain.at(-1)!;
    let retryable: boolean | undefined;
    let overloaded: boolean | undefined;
    let remote: boolean | undefined;
    for (const cause of chain) {
      retryable ??= ownBoolean(cause, 'retryable');
      overloaded ??= ownBoolean(cause, 'overloaded');
      remote ??= ownBoolean(cause, 'remote');
    }
    return {
      errorType: errorType(origin),
      ...(retryable === undefined ? {} : { retryable }),
      ...(overloaded === undefined ? {} : { overloaded }),
      ...(remote === undefined ? {} : { remote }),
    };
  } catch {
    return { errorType: 'other' };
  }
}
