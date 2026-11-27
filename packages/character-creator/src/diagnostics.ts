import { OpeningRuleError } from '@daoyuan/domain/opening/issues';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import {
  createHostTraceId, readHostFailure, readHostFailureEvidence, readHostOperationEnding, type HostFailureEvidence,
} from '@daoyuan/tavern-runtime/host-operations';
import { CreatorError, creatorMessageOf, type CreatorMessage, type CreatorMessageKey } from './i18n';
import { OpeningStorageError } from './persistence/chat-draft';
import { characterCreatorBuildIdentity } from './build-identity';

export type CreatorOperation =
  | 'load-draft' | 'save-draft' | 'reload-draft' | 'reset-draft' | 'edit-draft'
  | 'start-opening' | 'resume-opening' | 'retry-opening' | 'file' | 'load-directory';
/** What is known about chat and draft state after a failed operation. */
export type CreatorFailureOutcome =
  | 'chat-unchanged' | 'draft-unchanged' | 'draft-not-saved' | 'draft-unconfirmed' | 'opening-pending' | 'opening-awaiting-generation';
/**
 * A failure shown to the user. The rendered key is localized; `reason`,
 * `outcome` and `diagnostic` are stable English evidence that can be copied.
 */
export type CreatorFailure = CreatorMessage & Readonly<{
  operation: CreatorOperation;
  reason: string;
  outcome: CreatorFailureOutcome;
  diagnostic: string;
}>;
export type CreatorFeedback = CreatorMessage | CreatorFailure;

export const creatorOutcomeMessages: Readonly<Record<CreatorFailureOutcome, CreatorMessageKey>> = {
  'chat-unchanged': 'The chat was not changed.',
  'draft-unchanged': 'The draft was not changed.',
  'draft-not-saved': 'The latest edits are only on this page and were not saved.',
  'draft-unconfirmed': 'The browser did not confirm the saved draft. Treat it as unsaved.',
  'opening-awaiting-generation': 'Floor zero is saved. You can generate the first turn again.',
  'opening-pending': 'A recovery record is kept. The chat may already contain part of this opening. Continue the opening to confirm the result.',
};

const MAX_LINE = 600;

export function isCreatorFailure(value: CreatorFeedback | null | undefined): value is CreatorFailure {
  return value !== null && value !== undefined && 'diagnostic' in value;
}

/** The trace of the host operation each failure ended, for its copyable evidence. */
const failureTraces = new WeakMap<object, string>();

/** Records that `error` ended the host operation `traceId`; its report is already logged. */
export function recordCreatorFailureTrace(error: unknown, traceId: string): void {
  if (typeof error === 'object' && error !== null) failureTraces.set(error, traceId);
}

/** A creator check, opening rule or storage outcome: expected failures with their own message. */
export function isCreatorOutcome(error: unknown): boolean {
  return error instanceof CreatorError || error instanceof OpeningRuleError || error instanceof OpeningStorageError;
}

/**
 * Stable reason families: an expected host-operation ending, storage/rule
 * codes, a host failure in the causes, a known creator check, or an
 * unexpected error.
 */
function creatorFailureReason(error: unknown, evidence = readHostFailureEvidence(error)): string {
  const links = [error, ...causeLinks(error)];
  const ending = links.map(readHostOperationEnding).find((value) => value !== null);
  if (ending) return `ended.${ending}`;
  if (error instanceof OpeningStorageError) return `storage.${error.code}`;
  if (error instanceof OpeningRuleError) return `rule.${error.code}`;
  const hostFailure = links.map(readHostFailure).find((value) => value !== null);
  if (hostFailure) return `host.${hostFailure.reason}`;
  if (evidence.hostOperation === 'generate') return 'host.generate';
  if (error instanceof CreatorError) return 'creator';
  return 'unexpected';
}

/**
 * Host failures and unexpected errors are defects worth a console report;
 * expected endings, creator checks, rules and storage outcomes are not.
 */
export function isReportableCreatorFailure(error: unknown): boolean {
  return isReportableReason(creatorFailureReason(error));
}

function isReportableReason(reason: string): boolean {
  return reason === 'unexpected' || reason.startsWith('host.');
}

/**
 * The stored draft differs from what this page last observed, after another
 * window's write or an unconfirmed one of its own. Only an explicit reload
 * re-reads it; the writing window receives no storage event for its own write.
 */
export function needsDraftReload(value: CreatorFeedback | null | undefined): boolean {
  return isCreatorFailure(value) && (value.reason === 'storage.conflict' || value.reason === 'storage.unconfirmed');
}

/** The storage outcome of a failed draft write. */
export function draftSaveOutcome(error: unknown): CreatorFailureOutcome {
  return error instanceof OpeningStorageError && error.code === 'unconfirmed' ? 'draft-unconfirmed' : 'draft-not-saved';
}

function bounded(text: string): string {
  const line = text.replace(/\s+/gu, ' ').trim();
  return line.length > MAX_LINE ? `${line.slice(0, MAX_LINE)}… (${line.length} characters)` : line;
}

type ErrorLike = { name: string; message: string; cause?: unknown; issues?: unknown };
/**
 * Errors from the Tavern window (its storage, helpers) belong to another realm
 * and fail this iframe's `instanceof Error`, so inspect their shape instead.
 */
function isErrorLike(value: unknown): value is ErrorLike {
  if (value instanceof Error) return true;
  if (typeof value !== 'object' || value === null) return false;
  const tag = Object.prototype.toString.call(value);
  return (tag === '[object Error]' || tag === '[object DOMException]'
    || (typeof (value as { stack?: unknown }).stack === 'string'))
    && typeof (value as { name?: unknown }).name === 'string'
    && typeof (value as { message?: unknown }).message === 'string';
}

export function describeCreatorError(value: unknown): string {
  if (isErrorLike(value)) {
    const issues = (value as { issues?: unknown }).issues;
    if (value.name === 'ZodError' && Array.isArray(issues)) {
      const listed = issues.slice(0, 5).map((issue: { path?: unknown[]; message?: unknown }) =>
        `${(issue.path ?? []).map(String).join('.') || '(root)'}: ${String(issue.message)}`);
      return bounded(`ZodError: ${issues.length} issue(s): ${listed.join('; ')}${issues.length > listed.length ? '; …' : ''}`);
    }
    return bounded(`${value.name}: ${value.message}`);
  }
  try { return bounded(`${typeof value}: ${JSON.stringify(value) ?? String(value)}`); }
  catch { return `${typeof value}: (unserializable)`; }
}

function causeLinks(error: unknown): unknown[] {
  const links: unknown[] = [];
  const seen = new Set<unknown>([error]);
  let current = isErrorLike(error) ? error.cause : undefined;
  while (current !== undefined && !seen.has(current) && links.length <= REPORTED_FAILURE_LIMITS.causes) {
    seen.add(current);
    links.push(current);
    current = isErrorLike(current) ? current.cause : undefined;
  }
  return links;
}

function causeChain(error: unknown): string[] {
  const links = causeLinks(error);
  const lines = links.slice(0, REPORTED_FAILURE_LIMITS.causes).map(describeCreatorError);
  const last = links.at(-1) ?? error;
  const next = isErrorLike(last) ? last.cause : undefined;
  if (links.length > REPORTED_FAILURE_LIMITS.causes) lines.push('(further causes omitted)');
  else if (next !== undefined) lines.push('(cyclic cause)');
  return lines;
}

/** Allowlisted host facts, so a pasted report matches the console's trace and evidence. */
function hostEvidenceLines(error: unknown, evidence: HostFailureEvidence, traceId: string | undefined): string[] {
  const reason = [error, ...causeLinks(error)].map(readHostFailure).find((value) => value !== null)?.reason;
  return Object.entries({
    trace: traceId,
    'host.reason': reason,
    'host.operation': evidence.hostOperation,
    'host.phase': evidence.hostPhase,
    'host.writeTarget': evidence.writeTarget,
    'host.timeoutMs': evidence.timeoutMs,
    'host.deadlineMs': evidence.deadlineMs,
    'host.elapsedMs': evidence.elapsedMs,
    'host.timerLagMs': evidence.timerLagMs,
    'host.providerStatus': evidence.providerStatus,
  }).flatMap(([key, value]) => value === undefined ? [] : [`${key}: ${value}`]);
}

/**
 * Keep the original failure as evidence instead of only its localized text.
 * Host failures and unexpected errors are logged locally once, with the trace
 * this diagnostic shows: by their host operation, or here when none reported
 * them. Nothing here sends a remote report.
 */
export function creatorFailureOf(
  error: unknown,
  fallback: CreatorMessageKey,
  context: { operation: CreatorOperation; outcome: CreatorFailureOutcome; subject?: Readonly<Record<string, string | number | null | undefined>> },
): CreatorFailure {
  const evidence = readHostFailureEvidence(error);
  const reason = creatorFailureReason(error, evidence);
  const outcome = context.outcome === 'opening-pending' && evidence.hostOperation === 'generate'
    ? 'opening-awaiting-generation' : context.outcome;
  const message = creatorMessageOf(error, evidence.hostOperation === 'generate' ? 'Tavern could not generate the first turn.' : fallback);
  const build = characterCreatorBuildIdentity();
  let traceId = typeof error === 'object' && error !== null ? failureTraces.get(error) : undefined;
  if (traceId === undefined && isReportableReason(reason)) {
    // No host operation reported this failure, so it is logged here once.
    traceId = createHostTraceId();
    recordCreatorFailureTrace(error, traceId);
    console.error(`[DaoYuan Character Creator] ${context.operation} failed [trace=${traceId}]`, error);
  }
  const lines = [
    'DaoYuan Character Creator failure',
    `operation: ${context.operation}`,
    `reason: ${reason}`,
    `outcome: ${outcome}`,
    `occurredAt: ${new Date().toISOString()}`,
    `build.id: ${build.buildId}`,
    `build.workshopOrigin: ${build.workshopOrigin}`,
    ...Object.entries(context.subject ?? {}).map(([key, value]) => `subject.${key}: ${value ?? 'unavailable'}`),
    ...hostEvidenceLines(error, evidence, traceId),
    `error: ${error === undefined ? 'unavailable' : describeCreatorError(error)}`,
    ...causeChain(error).map((line, index) => `cause.${index + 1}: ${line}`),
  ];
  return { key: message.key, ...(message.params ? { params: message.params } : {}),
    operation: context.operation, reason, outcome, diagnostic: lines.join('\n') };
}
