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
 */

/** LinkedErrors' default: at most five causes beyond the reported error. */
const MAX_CAUSES = 5;
/** Sentry's exception message limit. */
const MAX_TEXT_LENGTH = 16_384;
const MAX_NAME_LENGTH = 256;
/** Further causes are counted, not read, up to this depth. */
const MAX_COUNTED_CAUSES = 64;
const TRUNCATION_MARKER_LENGTH = 40;

const workerErrorTextSchemaV1 = z.object({
  name: z.string().max(MAX_NAME_LENGTH + TRUNCATION_MARKER_LENGTH),
  message: z.string().max(MAX_TEXT_LENGTH + TRUNCATION_MARKER_LENGTH),
  /** Absent when the value had no readable stack, for example a string cause. */
  stack: z.string().max(MAX_TEXT_LENGTH + TRUNCATION_MARKER_LENGTH).optional(),
});

export const workshopWorkerExceptionSchemaV1 = workerErrorTextSchemaV1.extend({
  causes: z.array(workerErrorTextSchemaV1).max(MAX_CAUSES),
  /** Causes beyond `causes`, so a bounded chain is not read as complete. */
  omittedCauseCount: z.number().int().nonnegative().max(MAX_COUNTED_CAUSES),
});

export type WorkshopWorkerExceptionV1 = z.infer<typeof workshopWorkerExceptionSchemaV1>;
type WorkerErrorTextV1 = z.infer<typeof workerErrorTextSchemaV1>;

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

function errorText(value: unknown): WorkerErrorTextV1 {
  if (!isObject(value)) {
    // A primitive cause, such as a Worker error event's message.
    return {
      name: value === null ? 'null' : typeof value,
      message: boundedText(String(value), MAX_TEXT_LENGTH),
    };
  }
  if (!isError(value)) {
    // Arbitrary objects can hold user content; only their presence is kept.
    return { name: 'Object', message: '' };
  }
  const stack = readString(() => value.stack);
  return {
    name: boundedText(readString(() => value.name) ?? 'Error', MAX_NAME_LENGTH),
    message: boundedText(readString(() => value.message) ?? '', MAX_TEXT_LENGTH),
    ...(stack === undefined ? {} : { stack: boundedText(stack, MAX_TEXT_LENGTH) }),
  };
}

/** Projects an error and its cause chain for a Worker reply. */
export function projectWorkshopWorkerException(error: Error): WorkshopWorkerExceptionV1 {
  const visited = new Set<unknown>([error]);
  const causes: WorkerErrorTextV1[] = [];
  let omittedCauseCount = 0;
  let current = readCause(error);
  while (current !== undefined && !visited.has(current)) {
    visited.add(current);
    if (causes.length < MAX_CAUSES) causes.push(errorText(current));
    else if (omittedCauseCount < MAX_COUNTED_CAUSES) omittedCauseCount += 1;
    else break;
    current = isObject(current) ? readCause(current) : undefined;
  }
  return { ...errorText(error), causes, omittedCauseCount };
}

function restoredError(text: WorkerErrorTextV1, cause: Error | undefined): Error {
  const error = new Error(text.message, cause === undefined ? undefined : { cause });
  Object.defineProperty(error, 'name', { value: text.name, configurable: true, writable: true });
  // The receiving realm's own stack would misplace the failure; a missing
  // stack stays missing.
  Object.defineProperty(error, 'stack', { value: text.stack, configurable: true, writable: true });
  return error;
}

/**
 * Rebuilds the Worker's error chain in this realm, so Sentry's LinkedErrors
 * and local Console output see the original names, messages and stacks.
 */
export function restoreWorkshopWorkerException(exception: WorkshopWorkerExceptionV1): Error {
  let cause: Error | undefined;
  for (const text of [...exception.causes].reverse()) cause = restoredError(text, cause);
  const error = restoredError(exception, cause);
  if (exception.omittedCauseCount > 0) {
    Object.defineProperty(error, 'omittedCauseCount', {
      value: exception.omittedCauseCount,
      configurable: true,
      enumerable: true,
      writable: true,
    });
  }
  return error;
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
  }
}

function sourcePosition(value: unknown): number | null {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : null;
}

/**
 * Classifies an `error` event on a Worker object. An `ErrorEvent` means the
 * Worker's code ran and threw; a plain `Event` means its script could not be
 * loaded, and nothing further is known.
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
