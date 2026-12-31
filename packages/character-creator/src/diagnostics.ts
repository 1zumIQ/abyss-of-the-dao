import type { $ZodIssue as ZodIssue } from 'zod/v4/core';
import { OpeningRuleError } from '@daoyuan/domain/opening/issues';
import { REPORTED_FAILURE_LIMITS } from '@daoyuan/monitoring/failure-limits';
import { formatFailureReport, type FailureReportFact } from '@daoyuan/monitoring/failure-report';
import {
  createHostFailureReport, createHostTraceId, createSurfaceFailureReporter, hostOperationLabel, readHostFailure, readHostFailureEvidence, readHostFailureReason,
  readHostOperationEnding, surfaceOperation, type HostOperationEnding,
  type HostFailureEvidence, type HostFailureReporter,
} from '@daoyuan/tavern-runtime/host-operations';
import { CreatorError, creatorMessageOf, type CreatorMessage, type CreatorMessageKey } from './i18n';
import { OpeningDirectoryError } from './directory/failure';
import { OpeningStorageError } from './persistence/chat-draft';
import { diagnosticTypeName, hostValueType, readOpeningMemoryJsonDiagnostic } from './host/memory-json';
import { characterCreatorBuildIdentity } from './build-identity';

export type CreatorOperation =
  | 'load-draft' | 'restore-chat' | 'save-draft' | 'reload-draft' | 'reset-draft' | 'edit-draft'
  | 'start-opening' | 'resume-opening' | 'retry-opening' | 'file' | 'load-directory';
/** What is known about chat and draft state after a failed operation. */
export type CreatorFailureOutcome =
  | 'chat-unchanged' | 'draft-unchanged' | 'draft-not-saved' | 'draft-unconfirmed' | 'opening-pending' | 'opening-awaiting-generation';
/**
 * A failure shown to the user. The rendered key is localized; `reason`,
 * `outcome` and `diagnostic` are stable English evidence that can be copied.
 * The reason of a reportable failure is the one its Sentry event carries.
 */
export type CreatorFailure = CreatorMessage & Readonly<{
  operation: CreatorOperation;
  reason: string;
  outcome: CreatorFailureOutcome;
  diagnostic: string;
  /**
   * The trace a reportable failure was logged and reported under: the Console
   * line's `trace`, the copied report's `Diagnostic ID` and the Sentry event's
   * `daoyuan.failure_id`. Expected outcomes have none.
   */
  failureId?: string;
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
const MAX_ZOD_DEPTH = 16;
const MAX_ZOD_ISSUES = 5;

export function isCreatorFailure(value: CreatorFeedback | null | undefined): value is CreatorFailure {
  return value !== null && value !== undefined && 'diagnostic' in value;
}

/** Names the Creator in the operation of every failure it reports. */
const SURFACE = 'character creator';

/**
 * Reportable Creator failures: the Console line, then the Workshop controller's
 * consented reporter on the Tavern page, under the trace the panel shows. The
 * Creator bundle has no SDK and no consent of its own.
 */
const surfaceReporter = createSurfaceFailureReporter({
  label: 'DaoYuan Character Creator',
  surface: SURFACE,
  start: () => globalThis.window,
  diagnostics: () => ({ creatorBuildId: characterCreatorBuildIdentity().buildId }),
});

/** Reports a host operation's failure when it is a defect rather than an expected outcome. */
export const creatorHostFailureReporter: HostFailureReporter = (report) => {
  if (classifyCreatorFailure(report.error).reportable) surfaceReporter(report);
};

type FailureTrace = Readonly<{ operation: string; traceId: string }>;

/** The host operation each failure ended, for its copyable evidence. */
const failureTraces = new WeakMap<object, FailureTrace>();

/** Records that `error` ended this host operation, which already reported a reportable one. */
export function recordCreatorFailureTrace(error: unknown, { operation, traceId }: FailureTrace): void {
  if (typeof error === 'object' && error !== null) failureTraces.set(error, { operation, traceId });
}

/** A creator check, opening rule or storage outcome: expected failures with their own message. */
export function isCreatorOutcome(error: unknown): boolean {
  return error instanceof CreatorError || error instanceof OpeningRuleError || error instanceof OpeningStorageError;
}

/** The expected host-operation ending an error or one of its causes carries, if any. */
export function readCreatorOperationEnding(error: unknown): HostOperationEnding | null {
  return [error, ...causeLinks(error)].map(readHostOperationEnding).find((value) => value !== null) ?? null;
}

/**
 * The failure's reason and whether it is a defect worth a report. Expected
 * endings, storage outcomes, opening rules and creator checks stay local and
 * name their own code; a directory that could not be read and any other failure has the reason its event carries.
 */
function classifyCreatorFailure(
  error: unknown,
  evidence = readHostFailureEvidence(error),
): Readonly<{ reason: string; reportable: boolean }> {
  const local = (reason: string) => ({ reason, reportable: false });
  const ending = readCreatorOperationEnding(error);
  if (ending) return local(`ended.${ending}`);
  if (error instanceof OpeningStorageError) return local(`storage.${error.code}`);
  if (error instanceof OpeningRuleError) return local(`rule.${error.code}`);
  if (error instanceof OpeningDirectoryError) return { reason: error.reason, reportable: true };
  if (error instanceof CreatorError && evidence.hostOperation !== 'generate' && readHostFailure(error) === null) return local('creator');
  return { reason: readHostFailureReason(error), reportable: true };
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

type ErrorLike = { name: string; message?: string; cause?: unknown; issues?: ZodIssue[] };
/**
 * Errors from the Tavern window (its storage, helpers) belong to another realm
 * and fail this iframe's `instanceof Error`, so inspect their shape instead.
 */
function isErrorLike(value: unknown): value is ErrorLike {
  if (typeof value !== 'object' || value === null) return false;
  const error = value as Partial<ErrorLike> & { stack?: unknown };
  if (error.name === 'ZodError' && Array.isArray(error.issues)) return true;
  if (typeof error.name !== 'string' || typeof error.message !== 'string') return false;
  const tag = Object.prototype.toString.call(value);
  return tag === '[object Error]' || tag === '[object DOMException]' || typeof error.stack === 'string';
}

// Keys below these fields belong to the player, card or extension.
const dynamicMapFields = new Set(['stat_data', 'statData', 'schema', 'initialized_lorebooks', 'sticky', 'cooldown', 'delay', 'entries']);
const diagnosticFields = new Set([
  ...dynamicMapFields,
  'chatState', 'characterId', 'characters', 'chatId', 'chat', 'chatMetadata', 'chatFile', 'chat_metadata',
  'world_info', 'quickReply', 'setList', 'set', 'isVisible', 'timedWorldInfo', 'lastInContextMessageId',
  'settings', 'world_names', 'worldbook', 'globalWorldbooks', 'characterWorldbooks', 'primary', 'additional',
  'target', 'avatar', 'characterName', 'coreVersion', 'messageId', 'swipeId', 'name', 'data', 'alternate_greetings',
  'reply', 'mes', 'is_user', 'is_system', 'swipe_id', 'swipes', 'variables', 'extra', 'swipe_info', 'send_date',
  'gen_started', 'gen_finished', 'model', 'type', 'display_text', 'is_ejs_processed',
  'daoyuanOpening', 'daoyuanOpeningSetup', 'daoyuanOpeningReply',
  // Creator recovery, receipts, drafts and presets.
  'schemaVersion', 'step', 'pending', 'attemptId', 'baseline', 'message', 'worldbookName', 'worldbookHash', 'cardManifestHash',
  'retainedHash', 'settingHash', 'layout', 'values', 'firstText', 'setupText', 'settingEntries', 'comment', 'content', 'mvu', 'skipped',
  'mode', 'protagonist', 'companion', 'companions', 'opening', 'kind', 'scene', 'text', 'gender', 'race', 'appearance', 'identity',
  'realm', 'spiritRoot', 'techniques', 'fortunes', 'description', 'proficiency', 'clothing', 'personality', 'age', 'abilities', 'backstory',
  'random', 'spiritRootRolls', 'fortuneRolls', 'spiritRootResult', 'candidates', 'selected', 'fortune', 'isTrue', 'cheat', 'ero', 'heavy',
  'customSelection', 'entryId', 'scope', 'displayName',
]);
// The two opening messages can store their swipe variables as either an array or an indexed record.
const indexedVariableRecords = new Set([
  'variables', 'message.variables', 'reply.variables', 'chat[0].variables', 'chat[1].variables',
  'chatFile[1].variables', 'chatFile[2].variables', 'baseline.message.variables',
  'pending.baseline.message.variables', 'data.pending.baseline.message.variables',
]);

function formatZodPath(path: PropertyKey[]): string {
  let result = '';
  let redactChildren = false;
  for (const key of path) {
    if ((typeof key === 'number' && Number.isInteger(key) && key >= 0)
      || (typeof key === 'string' && /^(?:0|[1-9]\d{0,11})$/u.test(key) && indexedVariableRecords.has(result))) {
      result += `[${key}]`;
    } else if (!redactChildren && typeof key === 'string' && diagnosticFields.has(key)) {
      result += `${result ? '.' : ''}${key}`;
      redactChildren = dynamicMapFields.has(key);
    } else {
      result += '[<key>]';
      redactChildren = true;
    }
  }
  return result || '(root)';
}

function hasDeeperIssue(issue: ZodIssue, depth: number): boolean {
  return issue.path.length > 0 || (depth < MAX_ZOD_DEPTH && issue.code === 'invalid_union' && Array.isArray(issue.errors)
    && issue.errors.some((branch) => branch.some((child) => hasDeeperIssue(child, depth + 1))));
}

const primitiveTypes = ['string', 'number', 'boolean', 'null', 'undefined', 'bigint', 'symbol', 'NaN'] as const;
function canonicalReceivedType(issue: ZodIssue, expected: string): string {
  if (expected === 'unknown') return 'unknown';
  // Default Zod 4 errors omit the input. Compare complete stock messages without invoking an accessor.
  const message: unknown = Object.getOwnPropertyDescriptor(issue, 'message')?.value;
  const label = expected === 'nan' ? 'NaN' : expected;
  return primitiveTypes.find((token) => message === `Invalid input: expected ${label}, received ${token}`) ?? 'unknown';
}

function describeZodIssues(issues: ZodIssue[]): string {
  type UnionTypes = { expected: Set<string>; received: string };
  const out = new Set<string>();
  let truncated = false;
  function add(path: PropertyKey[], summary: string) {
    const line = `${formatZodPath(path)}: ${summary}`;
    if (out.size < MAX_ZOD_ISSUES || out.has(line)) out.add(line);
    else truncated = true;
  }
  function visit(issue: ZodIssue, base: PropertyKey[], depth: number, union?: UnionTypes): void {
    const path = [...base, ...issue.path];
    if (issue.code === 'invalid_union' && Array.isArray(issue.errors) && issue.errors.some((branch) => branch.length)) {
      if (depth < MAX_ZOD_DEPTH) {
        // Branch paths in Zod 4 start at the union. Prefer the alternatives that reached a field.
        const deeper = issue.errors.filter((branch) => branch.some((child) => hasDeeperIssue(child, depth + 1)));
        const types = deeper.length ? undefined : union ?? { expected: new Set<string>(), received: 'unknown' };
        for (const branch of deeper.length ? deeper : issue.errors) {
          for (const child of branch) {
            visit(child, path, depth + 1, types);
            if (truncated && out.size === MAX_ZOD_ISSUES) return;
          }
        }
        if (!union && types?.expected.size) add(path, `expected ${[...types.expected].join(' | ')}, received ${types.received}`);
        return;
      }
      truncated = true;
    }
    if (issue.code === 'invalid_type') {
      const explicit = 'received' in issue ? issue.received : undefined;
      const expected = diagnosticTypeName(issue.expected);
      const received = explicit !== undefined ? diagnosticTypeName(explicit)
        : 'input' in issue ? hostValueType(issue.input) : canonicalReceivedType(issue, expected);
      if (!union) { add(path, `expected ${expected}, received ${received}`); return; }
      if (union.expected.size < 8) union.expected.add(expected);
      else if (!union.expected.has(expected)) truncated = true;
      // A number branch can explicitly identify Infinity where another branch only saw a number.
      if (explicit !== undefined || 'input' in issue || union.received === 'unknown') union.received = received;
    } else if (issue.code === 'unrecognized_keys') {
      add(path, `unrecognized_keys (${issue.keys.length})`);
    } else if (issue.code === 'invalid_union') {
      add(path, typeof issue.discriminator === 'string' ? 'Invalid discriminator' : 'invalid_union');
    } else if (issue.code === 'custom') {
      add(path, readOpeningMemoryJsonDiagnostic(issue) ?? 'custom');
    } else if (issue.code === 'too_small' || issue.code === 'too_big' || issue.code === 'invalid_key' || issue.code === 'invalid_element') {
      add(path, `${issue.code} (${diagnosticTypeName(issue.origin)})`);
    } else if (issue.code === 'invalid_format' || issue.code === 'invalid_value' || issue.code === 'not_multiple_of') {
      add(path, issue.code);
    } else {
      add(path, 'unknown issue');
    }
  }
  for (const issue of issues) {
    visit(issue, [], 0);
    if (truncated && out.size === MAX_ZOD_ISSUES) break;
  }
  return bounded(`ZodError: ${out.size}${truncated ? '+' : ''} issue(s): ${[...out].join('; ')}${truncated ? '; ...' : ''}`);
}

export function describeCreatorError(value: unknown): string {
  if (isErrorLike(value)) {
    if (value.name === 'ZodError' && Array.isArray(value.issues)) return describeZodIssues(value.issues);
    return bounded(`${value.name}: ${value.message ?? ''}`);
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

/** Allowlisted host facts, so a pasted report matches the event's evidence. */
function hostFacts(evidence: HostFailureEvidence): readonly FailureReportFact[] {
  return [
    ['Host operation', evidence.hostOperation],
    ['Host phase', evidence.hostPhase],
    ['Write target', evidence.writeTarget],
    ['Timeout (ms)', evidence.timeoutMs],
    ['Deadline (ms)', evidence.deadlineMs],
    ['Elapsed (ms)', evidence.elapsedMs],
    ['Timer lag (ms)', evidence.timerLagMs],
    ['Host HTTP status', evidence.providerStatus],
  ];
}

/**
 * Keep the original failure as evidence instead of only its localized text.
 * Host failures and unexpected errors are reported once, with the trace this
 * diagnostic shows: by their host operation, or here when none reported them.
 */
export function creatorFailureOf(
  error: unknown,
  fallback: CreatorMessageKey,
  context: { operation: CreatorOperation; outcome: CreatorFailureOutcome; subject?: Readonly<Record<string, string | number | null | undefined>> },
): CreatorFailure {
  const evidence = readHostFailureEvidence(error);
  const { reason, reportable } = classifyCreatorFailure(error, evidence);
  const outcome = context.outcome === 'opening-pending' && evidence.hostOperation === 'generate'
    ? 'opening-awaiting-generation' : context.outcome;
  const message = creatorMessageOf(error, evidence.hostOperation === 'generate' ? 'Tavern could not generate the first turn.' : fallback);
  const build = characterCreatorBuildIdentity();
  let trace = typeof error === 'object' && error !== null ? failureTraces.get(error) : undefined;
  if (trace === undefined) {
    // A failure Workshop already recorded keeps its ID, so both records and the copied report meet.
    const recorded = error instanceof OpeningDirectoryError ? error.failureId : undefined;
    trace = { operation: context.operation, traceId: recorded ?? createHostTraceId() };
    recordCreatorFailureTrace(error, trace);
    // No host operation reported this failure, so it is reported here once.
    if (reportable) surfaceReporter(createHostFailureReport({ ...trace, error }));
  }
  const lines = [
    formatFailureReport({
      // An expected outcome has no record its ID could resolve to.
      reference: reportable ? trace.traceId : null,
      app: 'scripts',
      runtime: 'tavern',
      release: build.buildId,
      time: Date.now(),
      operation: hostOperationLabel(surfaceOperation(SURFACE, trace.operation)),
      reason,
      facts: [['Creator action', context.operation], ['Creator outcome', outcome], ...hostFacts(evidence)],
      // The causes are listed below: their schema paths can hold the player's own keys, which only this surface redacts.
    }),
    `build.workshopOrigin: ${build.workshopOrigin}`,
    ...Object.entries(context.subject ?? {}).map(([key, value]) => `subject.${key}: ${value ?? 'unavailable'}`),
    `error: ${error === undefined ? 'unavailable' : describeCreatorError(error)}`,
    ...causeChain(error).map((line, index) => `cause.${index + 1}: ${line}`),
  ];
  return { key: message.key, ...(message.params ? { params: message.params } : {}),
    operation: context.operation, reason, outcome, diagnostic: lines.join('\n'),
    ...(reportable ? { failureId: trace.traceId } : {}) };
}
