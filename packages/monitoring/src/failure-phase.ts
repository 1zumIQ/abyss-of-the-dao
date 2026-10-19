import 'server-only';

import { traceOperation } from '@daoyuan/monitoring/tracing';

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
  if (!isObject(error) || recordedPhase(error) !== undefined) return;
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
