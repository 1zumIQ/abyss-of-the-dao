import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { z } from 'zod';

/**
 * Error text a Local Preview Worker reply carries across `postMessage`.
 *
 * Browser structured clone keeps an Error's message and stack but replaces
 * its class name with `Error`. WebKit also drops its `cause`, and Chromium
 * refuses the whole message when any cause cannot be cloned. Replies therefore
 * carry the name, message and stack of the error and its causes as bounded
 * text, and the receiving realm rebuilds Error objects for its reporter. Own
 * properties are not copied: facts a reader needs travel as explicit fields.
 * The causes and text keep the reported-failure limits; a page and its Worker
 * come from one build, so they always share them.
 */

const MAX_NAME_LENGTH = 256;
/** Further causes are counted, not read, up to this depth. */
const MAX_COUNTED_CAUSES = 64;
const TRUNCATION_MARKER_LENGTH = 40;

const workerErrorTextSchema = z.object({
  name: z.string().max(MAX_NAME_LENGTH + TRUNCATION_MARKER_LENGTH),
  message: z.string().max(REPORTED_FAILURE_LIMITS.textLength + TRUNCATION_MARKER_LENGTH),
  /** Absent when the value had no readable stack, for example a string cause. */
  stack: z.string().max(REPORTED_FAILURE_LIMITS.textLength + TRUNCATION_MARKER_LENGTH).optional(),
});

export const workshopWorkerExceptionSchema = workerErrorTextSchema.extend({
  causes: z.array(workerErrorTextSchema).max(REPORTED_FAILURE_LIMITS.causes),
  /** Causes beyond `causes`, so a bounded chain is not read as complete. */
  omittedCauseCount: z.number().int().nonnegative().max(MAX_COUNTED_CAUSES),
});

export type WorkshopWorkerException = z.infer<typeof workshopWorkerExceptionSchema>;
type WorkerErrorText = z.infer<typeof workerErrorTextSchema>;

/**
 * The transported text of each rebuilt error. It is already bounded, so
 * forwarding it across another boundary must not bound it again: that would
 * replace each stated original length with the bounded one.
 */
const transportedText = new WeakMap<object, WorkerErrorText>();

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null) || typeof value === 'function';
}

/** Bounds text and states how long it was, so truncation is never silent. */
function boundedText(value: string, limit: number): string {
  return value.length <= limit
    ? value
    : `${value.slice(0, limit)}... (${value.length} characters)`;
}

function readString(read: () => unknown): string | undefined {
  try {
    const value = read();
    return typeof value === 'string' ? value : undefined;
  } catch {
    // A throwing accessor or proxy leaves the text unavailable.
    return undefined;
  }
}

function readCause(value: object): unknown {
  try {
    const property = Object.getOwnPropertyDescriptor(value, 'cause');
    return property !== undefined && 'value' in property ? property.value : undefined;
  } catch {
    return undefined;
  }
}

function isError(value: object): value is Error {
  try {
    return value instanceof Error;
  } catch {
    // A revoked proxy cannot be inspected.
    return false;
  }
}

function errorText(value: unknown): WorkerErrorText {
  if (!isObject(value)) {
    // A primitive cause, such as a Worker error event's message.
    return {
      name: value === null ? 'null' : typeof value,
      message: boundedText(String(value), REPORTED_FAILURE_LIMITS.textLength),
    };
  }
  const transported = transportedText.get(value);
  if (transported !== undefined) return transported;
  if (!isError(value)) {
    // Arbitrary objects can hold user content; only their presence is kept.
    return { name: 'Object', message: '' };
  }
  const stack = readString(() => value.stack);
  return {
    name: boundedText(readString(() => value.name) ?? 'Error', MAX_NAME_LENGTH),
    message: boundedText(readString(() => value.message) ?? '', REPORTED_FAILURE_LIMITS.textLength),
    ...(stack === undefined ? {} : { stack: boundedText(stack, REPORTED_FAILURE_LIMITS.textLength) }),
  };
}

function previousOmittedCauseCount(value: unknown): number {
  return isObject(value) && isError(value) && value instanceof RestoredWorkerError
    ? value.omittedCauseCount ?? 0
    : 0;
}

/** Projects an error and its cause chain for a Worker reply. */
export function projectWorkshopWorkerException(error: Error): WorkshopWorkerException {
  const visited = new Set<unknown>([error]);
  const causes: WorkerErrorText[] = [];
  let omittedCauseCount = previousOmittedCauseCount(error);
  let current = readCause(error);
  while (current !== undefined && !visited.has(current)) {
    visited.add(current);
    omittedCauseCount = Math.min(MAX_COUNTED_CAUSES, omittedCauseCount + previousOmittedCauseCount(current));
    if (causes.length < REPORTED_FAILURE_LIMITS.causes) causes.push(errorText(current));
    else if (omittedCauseCount < MAX_COUNTED_CAUSES) omittedCauseCount += 1;
    else break;
    current = isObject(current) ? readCause(current) : undefined;
  }
  return { ...errorText(error), causes, omittedCauseCount };
}

/** Keeps already omitted causes available when the parent Worker forwards this error. */
class RestoredWorkerError extends Error {
  declare readonly omittedCauseCount?: number;

  constructor(text: WorkerErrorText, cause: Error | undefined, omittedCauseCount = 0) {
    super(text.message, cause === undefined ? undefined : { cause });
    Object.defineProperty(this, 'name', { value: text.name, configurable: true, writable: true });
    // The receiving realm's own stack would misplace the failure; a missing
    // stack stays missing.
    Object.defineProperty(this, 'stack', { value: text.stack, configurable: true, writable: true });
    if (omittedCauseCount > 0) this.omittedCauseCount = omittedCauseCount;
    transportedText.set(this, {
      name: text.name,
      message: text.message,
      ...(text.stack === undefined ? {} : { stack: text.stack }),
    });
  }
}

/**
 * Rebuilds the Worker's error chain in this realm, so Sentry's LinkedErrors
 * and local Console output see the original names, messages and stacks.
 */
export function restoreWorkshopWorkerException(exception: WorkshopWorkerException): Error {
  let cause: Error | undefined;
  for (const text of [...exception.causes].reverse()) cause = new RestoredWorkerError(text, cause);
  return new RestoredWorkerError(exception, cause, exception.omittedCauseCount);
}

/**
 * A Worker's uncaught exception as its owner observes it. Browsers deliver it
 * as an `ErrorEvent` whose `error` is null: only the message and the source
 * location cross the realm boundary.
 */
export class WorkshopWorkerUncaughtError extends Error {
  constructor(
    message: string,
    readonly filename: string | null,
    readonly lineno: number | null,
    readonly colno: number | null,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'WorkshopWorkerUncaughtError';
    // Use the reported script location, not the owner's error-handler stack.
    this.stack = `${this.name}: ${message}`;
    if (filename !== null) {
      const position = lineno === null ? filename
        : `${filename}:${lineno}${colno === null ? '' : `:${colno}`}`;
      this.stack += `\n    at ${position}`;
    }
  }
}

function sourcePosition(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/**
 * Classifies an `error` event on a Worker object. An `ErrorEvent` reports a
 * script failure during parsing, evaluation or execution. A plain `Event`
 * reports a load failure without further script diagnostics.
 */
export function readWorkshopWorkerErrorEvent(event: Event): Readonly<{
  stage: 'worker-runtime' | 'worker-load';
  cause?: Error;
}> {
  if (typeof ErrorEvent === 'undefined' || !(event instanceof ErrorEvent)) {
    return { stage: 'worker-load' };
  }
  const error: unknown = event.error;
  return {
    stage: 'worker-runtime',
    cause: new WorkshopWorkerUncaughtError(
      typeof event.message === 'string' && event.message !== ''
        ? event.message
        : 'Workshop Worker reported an uncaught error without a message',
      typeof event.filename === 'string' && event.filename !== '' ? event.filename : null,
      sourcePosition(event.lineno),
      sourcePosition(event.colno),
      // A same-realm runtime, such as a test double, can still supply the Error.
      error instanceof Error ? { cause: error } : undefined,
    ),
  };
}
