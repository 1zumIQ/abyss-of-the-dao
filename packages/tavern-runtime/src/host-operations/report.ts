import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';

import { readFailureReason } from './errors';
import { isHostRecord, readProperty } from './values';

/** Structured facts the failing owner adds, such as the controller's Ledger and persistence evidence. */
export type HostFailureDiagnostics = Readonly<Record<string, unknown>>;

/**
 * Host facts copied from a failure and its causes. Only these keys leave the
 * error, so arbitrary error properties, names and content never reach a report.
 */
export type HostFailureEvidence = Readonly<{
  hostOperation?: string;
  hostPhase?: string;
  writeTarget?: string;
  submission?: string;
  timeoutMs?: number;
  deadlineMs?: number;
  elapsedMs?: number;
  timerLagMs?: number;
  providerStatus?: number;
  /** The failed HTTP request: method, pathname, timing and response framing. */
  request?: Readonly<Record<string, string | number | boolean | Readonly<Record<string, string | number | boolean>>>>;
  /** Owned host requests at the failure, pending first; timing and framing only. */
  reads?: readonly Readonly<Record<string, string | number | boolean>>[];
  /** What a refusing guard found different, in the host protocol's fixed vocabulary. */
  conflictOrigin?: string;
  /** The guard that refused the write. */
  conflictCheckpoint?: string;
}>;

export type HostFailureReport = Readonly<{
  operation: string;
  traceId: string;
  /** The Workshop action this operation serves, when one started it. */
  actionId?: string;
  reason: string;
  /**
   * Groups a classified failure across messages, values and releases. An
   * unclassified failure has none, so distinct defects keep the reporter's
   * own grouping instead of merging under one operation.
   */
  fingerprint?: readonly string[];
  /** The value actually thrown, which reporters capture as is. */
  error: unknown;
  evidence: HostFailureEvidence;
  diagnostics?: HostFailureDiagnostics;
}>;

export type HostFailureReporter = (report: HostFailureReport) => void;

const REQUEST_ROWS = 16;
const TEXT_LIMIT = 128;
const UNCLASSIFIED_REASONS: ReadonlySet<string> = new Set(['unexpected-error', 'non-error-thrown']);

const read = readProperty;

function isErrorLike(value: unknown): value is Error {
  return typeof value === 'object' && value !== null
    && typeof read(value, 'name') === 'string'
    && typeof read(value, 'message') === 'string';
}

/** The thrown value and the causes its report covers, nearest first. */
function causeChain(error: unknown): unknown[] {
  const chain: unknown[] = [];
  let current = error;
  while (chain.length <= REPORTED_FAILURE_LIMITS.causes && !chain.includes(current)) {
    chain.push(current);
    if (typeof current !== 'object' || current === null) break;
    current = read(current, 'cause');
    if (current === undefined) break;
  }
  return chain;
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value.slice(0, TEXT_LIMIT) : undefined;
}

/** A fixed-vocabulary label: lowercase words joined by hyphens, never free text. */
function label(value: unknown): string | undefined {
  return typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/u.test(value) ? value : undefined;
}

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function flatRecord(value: unknown): Record<string, string | number | boolean> | undefined {
  if (!isHostRecord(value)) return undefined;
  const flat: Record<string, string | number | boolean> = {};
  for (const [key, field] of Object.entries(value)) {
    if (typeof field === 'number' && Number.isFinite(field)) flat[key] = field;
    else if (typeof field === 'boolean') flat[key] = field;
    else if (typeof field === 'string') flat[key] = field.slice(0, TEXT_LIMIT);
  }
  return flat;
}

function requestEvidence(value: unknown): HostFailureEvidence['request'] {
  const flat = flatRecord(value);
  if (flat === undefined) return undefined;
  const response = flatRecord(read(value, 'response'));
  return Object.freeze({ ...flat, ...(response === undefined ? {} : { response }) });
}

/** Owned request rows, given as an array or as the bridge's `{ requests, omittedCount }`. */
function readsEvidence(value: unknown): HostFailureEvidence['reads'] {
  const requests = Array.isArray(value) ? value : read(value, 'requests');
  if (!Array.isArray(requests)) return undefined;
  const rows = requests.slice(0, REQUEST_ROWS).map(flatRecord)
    .filter((row) => row !== undefined);
  return Object.freeze(rows.map((row) => Object.freeze(row)));
}

const evidenceReaders = {
  hostOperation: text,
  hostPhase: text,
  writeTarget: text,
  submission: text,
  timeoutMs: count,
  deadlineMs: count,
  elapsedMs: count,
  timerLagMs: count,
  providerStatus: count,
  request: requestEvidence,
  reads: readsEvidence,
  conflictOrigin: label,
  conflictCheckpoint: label,
} as const satisfies { [Key in keyof HostFailureEvidence]-?: (value: unknown) => HostFailureEvidence[Key] };

/** The allowlisted host facts of a failure, each from the nearest error that states it. */
export function readHostFailureEvidence(error: unknown): HostFailureEvidence {
  const evidence: Record<string, unknown> = {};
  for (const link of causeChain(error)) {
    for (const [key, readValue] of Object.entries(evidenceReaders)) {
      if (evidence[key] !== undefined) continue;
      const value = (readValue as (value: unknown) => unknown)(read(link, key));
      if (value !== undefined) evidence[key] = value;
    }
  }
  return Object.freeze(evidence) as HostFailureEvidence;
}

function diagnosticReason(diagnostics: HostFailureDiagnostics | undefined): string | undefined {
  return text(read(read(diagnostics, 'diagnostic'), 'reason'));
}

/**
 * The failure's classification: the owner's diagnostic reason, then the
 * nearest cause that states a host or schema failure, then a fixed
 * unclassified category.
 */
export function readHostFailureReason(
  error: unknown,
  diagnostics?: HostFailureDiagnostics,
): string {
  const owned = diagnosticReason(diagnostics);
  if (owned !== undefined) return owned;
  for (const link of causeChain(error)) {
    const reason = readFailureReason(link);
    if (reason !== null) return reason;
  }
  return isErrorLike(error) ? 'unexpected-error' : 'non-error-thrown';
}

export function createHostFailureReport(input: Readonly<{
  operation: string;
  traceId: string;
  actionId?: string;
  error: unknown;
  diagnostics?: HostFailureDiagnostics;
}>): HostFailureReport {
  const evidence = readHostFailureEvidence(input.error);
  const reason = readHostFailureReason(input.error, input.diagnostics);
  return Object.freeze({
    operation: input.operation,
    traceId: input.traceId,
    ...(input.actionId === undefined ? {} : { actionId: input.actionId }),
    reason,
    ...(UNCLASSIFIED_REASONS.has(reason) ? {} : {
      fingerprint: Object.freeze([
        'tavern',
        input.operation,
        reason,
        evidence.hostOperation ?? evidence.writeTarget ?? '-',
      ]),
    }),
    error: input.error,
    evidence,
    ...(input.diagnostics === undefined ? {} : { diagnostics: input.diagnostics }),
  });
}

/** Every reported error and cause, so a wrapper of a reported failure is not reported again. */
export function reportedCauses(error: unknown): readonly object[] {
  return causeChain(error).filter((link): link is object => (
    typeof link === 'object' && link !== null
  ));
}

const correlationPattern = /^[a-zA-Z0-9_-]{8,128}$/u;

/** Local evidence: one console line per reported failure, with its trace. */
export function createConsoleHostFailureReporter(label: string): HostFailureReporter {
  return (report) => {
    try {
      const trace = correlationPattern.test(report.traceId) ? ` [trace=${report.traceId}]` : '';
      console.error(`[${label}] Tavern ${report.operation} failed${trace}`, report.error);
      // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- This is the local reporter of last resort; a host Console that throws leaves nowhere else to write.
    } catch {
      // Diagnostics must not replace the already-handled failure.
    }
  };
}

/** Delivers each report to every reporter; one failing reporter does not stop the rest. */
export function combineHostFailureReporters(
  ...reporters: readonly HostFailureReporter[]
): HostFailureReporter {
  return (report) => {
    for (const reporter of reporters) {
      try {
        reporter(report);
        // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The Console reporter runs first, so a remote reporter's failure leaves the failure logged locally with its trace.
      } catch {
        // Reporting never replaces the business result or another reporter.
      }
    }
  };
}
