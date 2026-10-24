import { OpeningRuleError } from '@daoyuan/catalog/opening/messages';
import { CreatorError, creatorMessageOf, type CreatorMessage, type CreatorMessageKey } from './i18n';
import { OpeningStorageError } from './persistence/chat-draft';
import { characterCreatorBuildIdentity } from './build-identity';

export type CreatorOperation =
  | 'load-draft' | 'save-draft' | 'reload-draft' | 'reset-draft' | 'edit-draft'
  | 'start-opening' | 'resume-opening' | 'retry-opening' | 'file' | 'load-directory';
/** What is known about chat and draft state after a failed operation. */
export type CreatorFailureOutcome =
  | 'chat-unchanged' | 'draft-unchanged' | 'draft-not-saved' | 'draft-unconfirmed' | 'opening-pending';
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
  'opening-pending': 'A recovery record is kept. The chat may already contain part of this opening. Continue the opening to confirm the result.',
};

const MAX_CAUSES = 5;
const MAX_LINE = 600;

export function isCreatorFailure(value: CreatorFeedback | null | undefined): value is CreatorFailure {
  return value !== null && value !== undefined && 'diagnostic' in value;
}

/** Stable reason families: storage/rule codes, a known creator check, or an unexpected error. */
function creatorFailureReason(error: unknown): string {
  if (error instanceof OpeningStorageError) return `storage.${error.code}`;
  if (error instanceof OpeningRuleError) return `rule.${error.code}`;
  if (error instanceof CreatorError) return 'creator';
  return 'unexpected';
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

function describe(value: unknown): string {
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

function causeChain(error: unknown): string[] {
  const lines: string[] = [];
  const seen = new Set<unknown>([error]);
  let current = isErrorLike(error) ? error.cause : undefined;
  while (current !== undefined && lines.length < MAX_CAUSES) {
    if (seen.has(current)) { lines.push('(cyclic cause)'); break; }
    seen.add(current);
    lines.push(describe(current));
    current = isErrorLike(current) ? current.cause : undefined;
  }
  if (current !== undefined && lines.length === MAX_CAUSES) lines.push('(further causes omitted)');
  return lines;
}

/**
 * Keep the original failure as evidence instead of only its localized text.
 * Unexpected errors are also logged locally with their original stack; nothing
 * here sends a remote report.
 */
export function creatorFailureOf(
  error: unknown,
  fallback: CreatorMessageKey,
  context: { operation: CreatorOperation; outcome: CreatorFailureOutcome; subject?: Readonly<Record<string, string | number | null | undefined>> },
): CreatorFailure {
  const message = creatorMessageOf(error, fallback);
  const reason = creatorFailureReason(error);
  const build = characterCreatorBuildIdentity();
  const lines = [
    'DaoYuan Character Creator failure',
    `operation: ${context.operation}`,
    `reason: ${reason}`,
    `outcome: ${context.outcome}`,
    `occurredAt: ${new Date().toISOString()}`,
    `build.id: ${build.buildId}`,
    `build.workshopOrigin: ${build.workshopOrigin}`,
    ...Object.entries(context.subject ?? {}).map(([key, value]) => `subject.${key}: ${value ?? 'unavailable'}`),
    `error: ${error === undefined ? 'unavailable' : describe(error)}`,
    ...causeChain(error).map((line, index) => `cause.${index + 1}: ${line}`),
  ];
  if (reason === 'unexpected') console.error(`[DaoYuan Character Creator] ${context.operation} failed:`, error);
  return { key: message.key, ...(message.params ? { params: message.params } : {}),
    operation: context.operation, reason, outcome: context.outcome, diagnostic: lines.join('\n') };
}
