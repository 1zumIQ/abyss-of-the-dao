import { failureCauses, readFailureFault } from '@daoyuan/monitoring/failure-facts';
import { failureFingerprint } from '@daoyuan/monitoring/failure-grouping';

import { readStatedFailureReason } from './errors';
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
  /** Owned host requests beyond those listed. */
  omittedReadCount?: number;
  /** What a refusing guard found different, in the host protocol's fixed vocabulary. */
  conflictOrigin?: string;
  /** The guard that refused the write. */
  conflictCheckpoint?: string;
  /** Why a submitted write has no proof that it was stored as asked. */
  unconfirmed?: string;
  /** Every failed step of an operation that went on past the first one. */
  failedSteps?: readonly Readonly<Record<string, string | number | boolean>>[];
}>;

export type HostFailureReport = Readonly<{
  operation: string;
  traceId: string;
  /** The Workshop action this operation serves, when one started it. */
  actionId?: string;
  reason: string;
  /**
   * Whether an owner or a cause named the reason. A classified failure is the
   * same one wherever its fingerprint recurs; unclassified failures of one
   * operation may be distinct defects.
   */
  classified: boolean;
  /** The Sentry grouping, from the policy every producer shares. */
  fingerprint: readonly string[];
  /** The value actually thrown, which reporters capture as is. */
  error: unknown;
  evidence: HostFailureEvidence;
  diagnostics?: HostFailureDiagnostics;
}>;

export type HostFailureReporter = (report: HostFailureReport) => void;

const REQUEST_ROWS = 16;
const TEXT_LIMIT = 128;

const read = readProperty;

function isErrorLike(value: unknown): value is Error {
  return typeof value === 'object' && value !== null
    && typeof read(value, 'name') === 'string'
    && typeof read(value, 'message') === 'string';
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value.slice(0, TEXT_LIMIT) : undefined;
}

/** A fixed-vocabulary label: lowercase words joined by hyphens, never free text. */
function label(value: unknown): string | undefined {
  return typeof value === 'string' && /^[a-z][a-z0-9-]{0,63}$/u.test(value) ? value : undefined;
}

/** Match the page's guard precedence without loading the controller protocol into bootstrap. */
export function readHostFailureCheckpoint({ evidence, diagnostics }: HostFailureReport): string | undefined {
  return evidence.conflictCheckpoint ?? label(read(read(diagnostics, 'hostCheck'), 'checkpoint'));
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

function rowsEvidence(value: unknown): HostFailureEvidence['reads'] {
  if (!Array.isArray(value)) return undefined;
  const rows = value.slice(0, REQUEST_ROWS).map(flatRecord)
    .filter((row) => row !== undefined);
  return Object.freeze(rows.map((row) => Object.freeze(row)));
}

/** Owned request rows, given as an array or as the bridge's `{ requests, omittedCount }`. */
function readsEvidence(value: unknown): HostFailureEvidence['reads'] {
  return rowsEvidence(Array.isArray(value) ? value : read(value, 'requests'));
}

function omittedReadCount(value: unknown): number | undefined {
  const requests = Array.isArray(value) ? value : read(value, 'requests');
  if (!Array.isArray(requests)) return undefined;
  const omitted = (count(read(value, 'omittedCount')) ?? 0) + Math.max(0, requests.length - REQUEST_ROWS);
  return omitted === 0 ? undefined : omitted;
}

type EvidenceReader<Key extends keyof HostFailureEvidence> = Readonly<{
  read: (value: unknown) => HostFailureEvidence[Key];
  /** The error property that holds the fact, when it has another name. */
  from?: string;
  /** Measured by the operation's own wait, so it never mixes with another operation's. */
  timing?: true;
}>;

const evidenceReaders: { readonly [Key in keyof HostFailureEvidence]-?: EvidenceReader<Key> } = {
  hostOperation: { read: text },
  hostPhase: { read: text, timing: true },
  writeTarget: { read: text },
  submission: { read: text },
  timeoutMs: { read: count, timing: true },
  deadlineMs: { read: count, timing: true },
  elapsedMs: { read: count, timing: true },
  timerLagMs: { read: count, timing: true },
  providerStatus: { read: count },
  request: { read: requestEvidence },
  reads: { read: readsEvidence, timing: true },
  omittedReadCount: { read: omittedReadCount, from: 'reads', timing: true },
  conflictOrigin: { read: label },
  conflictCheckpoint: { read: label },
  unconfirmed: { read: label },
  failedSteps: { read: rowsEvidence },
};

/**
 * The one reading of a failure's allowlisted host facts, each from the nearest
 * error that states it. Its phase, timings and requests all come from the
 * error that names the failed operation. Reports and the wire evidence are
 * projections of it.
 */
export function readHostFailureEvidence(error: unknown): HostFailureEvidence {
  const evidence: Record<string, unknown> = {};
  const chain = failureCauses(error);
  const timed = chain.find((link) => text(read(link, 'hostOperation')) !== undefined)
    ?? chain.find((link) => text(read(link, 'writeTarget')) !== undefined);
  for (const link of chain) {
    for (const [key, reader] of Object.entries(evidenceReaders)) {
      if (evidence[key] !== undefined) continue;
      if (reader.timing === true && timed !== undefined && link !== timed) continue;
      const value = reader.read(read(link, reader.from ?? key));
      if (value !== undefined) evidence[key] = value;
    }
  }
  return Object.freeze(evidence) as HostFailureEvidence;
}

/** The reason of a failure no owner and no cause classifies. */
function unclassifiedReason(error: unknown): 'unexpected-error' | 'non-error-thrown' {
  return isErrorLike(error) ? 'unexpected-error' : 'non-error-thrown';
}

/** The failure's classification, or a fixed category that names none. */
export function readHostFailureReason(error: unknown): string {
  return readStatedFailureReason(error) ?? unclassifiedReason(error);
}

/** The owner's diagnostic decides, unless it only says that the owner could not classify the failure. */
function classifyReport(error: unknown, diagnostics: HostFailureDiagnostics | undefined): string | null {
  const owned = text(read(read(diagnostics, 'diagnostic'), 'reason'));
  return owned === undefined || owned === 'unexpected-error' ? readStatedFailureReason(error) : owned;
}

/**
 * An operation as the single-token label every app uses. Tavern names its
 * operations in words; the shared tag and copied reports state them alike.
 */
export function hostOperationLabel(operation: string): string {
  return operation.trim().replace(/\s+/gu, '_');
}

export function createHostFailureReport(input: Readonly<{
  operation: string;
  traceId: string;
  actionId?: string;
  error: unknown;
  diagnostics?: HostFailureDiagnostics;
}>): HostFailureReport {
  const evidence = readHostFailureEvidence(input.error);
  const classification = classifyReport(input.error, input.diagnostics);
  const subject = evidence.hostOperation ?? evidence.writeTarget;
  return Object.freeze({
    operation: input.operation,
    traceId: input.traceId,
    ...(input.actionId === undefined ? {} : { actionId: input.actionId }),
    reason: classification ?? unclassifiedReason(input.error),
    classified: classification !== null,
    fingerprint: Object.freeze(failureFingerprint({
      app: 'tavern',
      runtime: 'tavern',
      owner: [input.operation],
      fault: readFailureFault(input.error),
      classification: classification ?? undefined,
      // Shipped groups end in `-` when the failure names no host operation.
      detail: [classification === null ? subject : subject ?? '-'],
    })),
    error: input.error,
    evidence,
    ...(input.diagnostics === undefined ? {} : { diagnostics: input.diagnostics }),
  });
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
