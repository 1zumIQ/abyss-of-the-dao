import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';

/**
 * What an error states about itself. An owner declares a failure once, on its
 * error class, as own properties: `_tag`, a single-token `reason` and, where it
 * has them, `code` and `stage`. Every reporter reads them here, so no reporter,
 * copied report or grouping rule interprets names, messages or stacks. This
 * module imports no runtime, SDK or schema library, so any bundle can use it.
 */

/** A write's known state effect. A lost acknowledgement is `unknown`, never `not_submitted`. */
export const FAILURE_OUTCOMES = [
  /** Nothing was sent. */
  'not_submitted',
  /** The owner of the state refused the write, and nothing changed. */
  'rejected',
  'committed',
  'partial',
  'unknown',
] as const;

export type FailureOutcome = (typeof FAILURE_OUTCOMES)[number];

/**
 * A single-token label: no spaces, so free text never becomes a tag or a
 * grouping component. The shipped Workshop failure record v1 accepts exactly
 * these labels, so relaxing the pattern widens that record too.
 */
export const FAILURE_LABEL = /^[A-Za-z0-9_.:-]{1,128}$/u;

/**
 * The reasons that say an owner did not recognise a failure. They are shown and
 * searched like any other, but never group one unknown defect with another.
 */
const UNCLASSIFIED_REASONS: ReadonlySet<string> = new Set(['unexpected-error', 'non-error-thrown']);

export function isClassifiedReason(reason: string): boolean {
  return !UNCLASSIFIED_REASONS.has(reason);
}

/** The label, or undefined for free text, an empty value or a non-string. */
export function failureLabel(value: unknown): string | undefined {
  return typeof value === 'string' && FAILURE_LABEL.test(value) ? value : undefined;
}

export type FailureFacts = Readonly<{
  /** The error's `_tag`. */
  kind: string;
  /** The specific check or mechanism that failed. */
  reason?: string;
  code?: string;
  /** The step of its owner's work that failed. */
  stage?: string;
}>;

/**
 * The shared dependency that failed below an operation, as that dependency
 * states it. Many operations run into the same failure of one component; the
 * component is what gets fixed, so reports group by it and keep the
 * operation as a searchable fact.
 */
export type FailureFault = Readonly<{
  component: string;
  reason: string;
  stage?: string;
  /** The status the component was answered with: an outage and a missing resource are different faults. */
  httpStatus?: number;
}>;

/** The nil-like failure ID an older generator used; it identifies nothing. */
export const PLACEHOLDER_FAILURE_ID = '00000000-0000-4000-8000-000000000000';
/** A Cloudflare Ray ID, with or without its data center. */
export const RAY_ID = /^[0-9a-f]{16}(?:-[A-Z]{3})?$/u;
/** A React render digest: an unsigned 32-bit decimal. */
export const RENDER_DIGEST = /^[0-9]{1,10}$/u;

export function isHttpStatus(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 100 && value <= 599;
}

/** An own data property; a getter is never run and a throwing proxy reads as absent. */
export function ownValue(error: object, key: string): unknown {
  try {
    return Object.getOwnPropertyDescriptor(error, key)?.value;
  } catch {
    // As documented: a proxy that refuses inspection has no such property.
    return undefined;
  }
}

/** Longer than any class hierarchy; it only stops a proxy that invents prototypes. */
const MAX_PROTOTYPES = 64;

/**
 * The error's `name`, which most errors inherit, without running an
 * application getter: only DOMException's native one is read. `Object` when
 * the value states no name. A throwing proxy throws here; each report decides
 * what it says about a value it cannot inspect.
 */
export function errorName(error: object): string {
  if (typeof DOMException !== 'undefined' && error instanceof DOMException) return error.name;
  let target: object | null = error;
  for (let depth = 0; target !== null && depth < MAX_PROTOTYPES; depth += 1) {
    const property = Object.getOwnPropertyDescriptor(target, 'name');
    if (property !== undefined) return typeof property.value === 'string' ? property.value : 'Object';
    target = Object.getPrototypeOf(target) as object | null;
  }
  return 'Object';
}

/** The error and the causes its report covers, nearest first. */
export function failureCauses(error: unknown): readonly object[] {
  const chain: object[] = [];
  let current = error;
  while (
    ((typeof current === 'object' && current !== null) || typeof current === 'function')
    && chain.length <= REPORTED_FAILURE_LIMITS.causes && !chain.includes(current)
  ) {
    chain.push(current);
    current = ownValue(current, 'cause');
  }
  return chain;
}

/** The facts a tagged error states, or undefined for an error that declares none. */
export function readFailureFacts(error: unknown): FailureFacts | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const kind = failureLabel(ownValue(error, '_tag'));
  if (kind === undefined) return undefined;
  const reason = failureLabel(ownValue(error, 'reason'));
  const code = failureLabel(ownValue(error, 'code'));
  const stage = failureLabel(ownValue(error, 'stage'));
  return Object.freeze({
    kind,
    ...(reason === undefined ? {} : { reason }),
    ...(code === undefined ? {} : { code }),
    ...(stage === undefined ? {} : { stage }),
  });
}

/**
 * The component failure an error is, or was caused by: the deepest tagged
 * error in its chain that also states its `component`. A store that could not
 * be reached because the database refused the connection is a database fault.
 */
export function readFailureFault(error: unknown): FailureFault | undefined {
  for (const cause of [...failureCauses(error)].reverse()) {
    const component = failureLabel(ownValue(cause, 'component'));
    const facts = component === undefined ? undefined : readFailureFacts(cause);
    if (component === undefined || facts === undefined) continue;
    const httpStatus = ownValue(cause, 'httpStatus');
    return Object.freeze({
      component,
      reason: facts.reason ?? facts.code ?? facts.kind,
      ...(facts.stage === undefined ? {} : { stage: facts.stage }),
      ...(isHttpStatus(httpStatus) ? { httpStatus } : {}),
    });
  }
  return undefined;
}

/**
 * Whether a deadline or an abort ended the failed work, by the platform's
 * `TimeoutError` and `AbortError` names, which DaoYuan's own deadline errors
 * carry too. Undefined for every other failure. It is a classification for an
 * owner whose error states no reason, such as a store client's.
 */
export function readInterruption(error: unknown): 'timeout' | 'aborted' | undefined {
  for (const cause of failureCauses(error)) {
    if (!(cause instanceof Error || (typeof DOMException !== 'undefined' && cause instanceof DOMException))) continue;
    if (cause.name === 'TimeoutError') return 'timeout';
    if (cause.name === 'AbortError') return 'aborted';
  }
  return undefined;
}
