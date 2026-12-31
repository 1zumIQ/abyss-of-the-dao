import type { WorkshopTavernStartupFailureReason } from '@daoyuan/domain/tavern/discovery';
import { formatFailureReport } from '@daoyuan/monitoring/failure-report';

import { readStatedFailureReason } from '../host-operations/errors';
import {
  combineHostFailureReporters,
  createConsoleHostFailureReporter,
  hostOperationLabel,
  readHostFailureReason,
  type HostFailureReporter,
} from '../host-operations/report';
import { readTavernFailureStage, reportWorkshopTavernErrorToSentry } from './sentry-reporter';

const reportedFailures = new WeakSet<object>();

export type WorkshopTavernFailureOperation =
  | 'bootstrap'
  | 'character change handling'
  | 'character pool preparation'
  | 'character pool release'
  | 'content runtime lifecycle subscription'
  | 'content runtime lifecycle unsubscription'
  | 'content runtime refresh'
  | 'controller construction'
  | 'controller invalidation'
  | 'controller result delivery'
  | 'controller result validation'
  | 'connection deadline'
  | 'frame loading'
  | 'frame startup'
  | 'frame message decoding'
  | 'frame message identity'
  | 'frame message sequencing'
  | 'lifecycle subscription'
  | 'lifecycle unsubscription'
  | 'message handling'
  | 'modal state delivery'
  | 'port message transport'
  | 'session offer delivery'
  | 'theme delivery';

type WorkshopTavernRuntimeFailureCode =
  | 'connection-timeout'
  | 'controller-result-invalid'
  | 'frame-load-invalid'
  | 'frame-startup-failed'
  | 'frame-message-invalid'
  | 'frame-message-mismatched'
  | 'frame-message-out-of-order'
  | 'port-messageerror';

export class WorkshopTavernRuntimeError extends Error {
  readonly _tag = 'WorkshopTavernRuntimeError';
  /** Why the step `code` names failed: the frame's or cause's own reason, or the code itself. */
  readonly reason: string;

  constructor(
    readonly code: WorkshopTavernRuntimeFailureCode,
    options?: ErrorOptions & Readonly<{ reason?: WorkshopTavernStartupFailureReason }>,
  ) {
    super(`Workshop Tavern runtime failed: ${code}`, options);
    this.name = 'WorkshopTavernRuntimeError';
    this.reason = options?.reason ?? readStatedFailureReason(options?.cause) ?? code;
  }
}

export type WorkshopTavernFailurePresentation = Readonly<{
  code: WorkshopTavernRuntimeFailureCode | 'runtime-error';
  operation: WorkshopTavernFailureOperation;
  /** The trace the Console line printed and the consented event's `daoyuan.failure_id`. */
  failureId: string;
  /** The classification the event's `daoyuan.reason` carries. */
  reason: string;
  details: string;
  /** The failed value; a copied report lists its causes by names and codes. */
  error: unknown;
}>;

function safeErrorLabel(error: Error): string {
  try {
    const name = typeof error.name === 'string' && error.name !== ''
      ? error.name
      : 'Error';
    const message = typeof error.message === 'string' ? error.message : '';
    return message === '' ? name : `${name}: ${message}`;
  } catch {
    // An error that hides its text is still named an error.
    return 'Error';
  }
}

function safeEventLabel(event: Event): string {
  try {
    return `Event: ${event.type || '(unknown type)'}`;
  } catch {
    // An event that hides its type is still named an event.
    return 'Event';
  }
}

function safeValueLabel(value: unknown): string {
  if (value instanceof Error) return safeErrorLabel(value);
  if (typeof Event !== 'undefined' && value instanceof Event) {
    return safeEventLabel(value);
  }
  if (value === null) return 'null';
  if (value === undefined) return 'undefined';
  if (typeof value === 'string') return value === '' ? '(empty string)' : value;
  if (
    typeof value === 'number'
    || typeof value === 'boolean'
    || typeof value === 'bigint'
    || typeof value === 'symbol'
  ) {
    try {
      return String(value);
    } catch {
      return `(${typeof value})`;
    }
  }
  return typeof value === 'function' ? 'Function' : 'Object';
}

function safeErrorCause(error: Error): Readonly<{
  present: boolean;
  value?: unknown;
}> {
  try {
    if (!('cause' in error)) {
      return { present: false };
    }
    return { present: true, value: error.cause };
  } catch {
    return { present: true, value: '(unreadable cause)' };
  }
}

function formatFailureDetails(error: unknown): string {
  const lines: string[] = [];
  const seen = new Set<object>();
  let current = error;
  let prefix = '';

  while (true) {
    if (isObject(current)) {
      if (seen.has(current)) {
        lines.push(`${prefix}[circular cause]`);
        break;
      }
      seen.add(current);
    }
    lines.push(`${prefix}${safeValueLabel(current)}`);
    if (!(current instanceof Error)) break;
    const cause = safeErrorCause(current);
    if (!cause.present) break;
    current = cause.value;
    prefix = 'Caused by: ';
  }

  return lines.join('\n');
}

export function presentWorkshopTavernFailure(
  operation: WorkshopTavernFailureOperation,
  error: unknown,
  failureId: string,
): WorkshopTavernFailurePresentation {
  try {
    return Object.freeze({
      code: error instanceof WorkshopTavernRuntimeError
        ? error.code
        : 'runtime-error',
      operation,
      failureId,
      reason: readHostFailureReason(error),
      details: formatFailureDetails(error),
      error,
    });
  } catch {
    return Object.freeze({
      code: 'runtime-error',
      operation,
      failureId,
      reason: 'unexpected-error',
      details: 'Unknown error',
      error,
    });
  }
}

/**
 * The text a user copies from a Tavern failure: the canonical block, whose
 * reference, operation, stage and reason are those of the consented event,
 * then the facts and messages this surface shows. Fixed English labels, so a
 * pasted report reads the same in every locale.
 */
export function formatWorkshopTavernFailureReport(
  failure: WorkshopTavernFailurePresentation,
  releaseId: string,
  facts: Readonly<Record<string, string>> = {},
): string {
  return [
    formatFailureReport({
      reference: failure.failureId,
      app: 'scripts',
      runtime: 'tavern',
      release: releaseId,
      time: Date.now(),
      operation: hostOperationLabel(failure.operation),
      stage: readTavernFailureStage(failure.error),
      reason: failure.reason,
      // `runtime-error` only says that no frame or controller step named a code.
      code: failure.code === 'runtime-error' ? null : failure.code,
      error: failure.error,
    }),
    ...Object.entries(facts).map(([label, value]) => `${label}: ${value.replace(/\s+/gu, ' ').trim()}`),
    'Details:',
    failure.details,
  ].join('\n');
}

/**
 * Copies a failure report through the Clipboard API of the window that
 * received the click, which may not be the caller's own frame. Resolves false
 * when the host denies or lacks the API; callers keep the facts selectable.
 */
export async function copyWorkshopTavernFailureReport(ownerWindow: Window, report: string): Promise<boolean> {
  try {
    const clipboard = ownerWindow.navigator.clipboard as Clipboard | undefined;
    if (typeof clipboard?.writeText !== 'function') return false;
    await clipboard.writeText(report);
    return true;
  } catch {
    // The browser refused the copy, as documented above.
    return false;
  }
}

function isObject(value: unknown): value is object {
  return (typeof value === 'object' && value !== null)
    || typeof value === 'function';
}

const deliverWorkshopTavernFailure = combineHostFailureReporters(
  createConsoleHostFailureReporter('DaoYuan Workshop'),
  (report) => reportWorkshopTavernErrorToSentry(report),
);

/**
 * The single Tavern failure owner for the Workshop runtime: local console
 * evidence, then consented Sentry delivery. Operation scopes report each
 * failure once per root; separate roots that reach the same thrown object
 * still deliver it once.
 */
export const workshopTavernFailureReporter: HostFailureReporter = (report) => {
  if (isObject(report.error)) {
    if (reportedFailures.has(report.error)) return;
    reportedFailures.add(report.error);
  }
  deliverWorkshopTavernFailure(report);
};
