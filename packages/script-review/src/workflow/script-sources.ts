import 'server-only';

import type {
  ScriptReviewAttemptPersistence,
  ScriptReviewPersistenceFailureCode,
  ScriptReviewScriptSource,
  ScriptReviewSubject,
} from '@daoyuan/script-review/server/persistence';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import { reportScriptReviewStageFailure, ScriptReviewStageIncident } from './stage-incident';
import {
  SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE,
  SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID,
  SCRIPT_REVIEW_SOURCE_UNAVAILABLE,
  type ScriptReviewStageFailure,
  type ScriptReviewStageInput,
} from './stages';

/** Reads the verified frozen review subject through the attempt repositories. */
export type ScriptReviewSubjectReader<Transaction> = Readonly<{
  persistence: Pick<ScriptReviewAttemptPersistence<Transaction>, 'readSubmissionReviewSubject'>;
  runTransaction: <Result>(operation: (transaction: Transaction) => Promise<Result>) => Promise<Result>;
}>;

/**
 * Why a stage has no source to analyse, and the finite failure it returns. A script replacement
 * that cannot be evaluated names its own reason; any other read failure is unverified source. The
 * Agent stage records the reason in its `prepare workspace` step, so these names never change.
 */
export const SCRIPT_REVIEW_SOURCE_FAILURES = {
  source_unavailable: SCRIPT_REVIEW_SOURCE_UNAVAILABLE,
  replacement_original_unavailable: SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE,
  replacement_patch_invalid: SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID,
} as const satisfies Record<string, ScriptReviewStageFailure>;

type SourceUnread = Readonly<{
  ok: false;
  reason: keyof typeof SCRIPT_REVIEW_SOURCE_FAILURES;
  failure: ScriptReviewStageFailure;
}>;

/** A stage's verified source, or why the stage analyses nothing. */
type ScriptReviewSourceRead<Value> = Readonly<{ ok: true; value: Value }> | SourceUnread;

/** Whether scripts are exactly the ones the precheck verified, in their order, replacements included. */
function coversVerifiedScripts(
  scripts: readonly Readonly<{ entryId: string }>[],
  input: ScriptReviewStageInput,
): boolean {
  return scripts.length === input.scriptEntryIds.length
    && scripts.every(({ entryId }, index) => entryId === input.scriptEntryIds[index]);
}

/**
 * The finite failure a stage returns for a source it could not read. What the
 * read answered is recorded here, since the stage's step output keeps only
 * the finite failure.
 */
function unread(
  input: ScriptReviewStageInput,
  code: ScriptReviewPersistenceFailureCode | 'scripts_changed',
  cause?: unknown,
): SourceUnread {
  reportScriptReviewStageFailure(new ScriptReviewStageIncident('source', code, { cause }), input);
  const reason = code === 'replacement_original_unavailable' || code === 'replacement_patch_invalid'
    ? code
    : 'source_unavailable';
  return { ok: false, reason, failure: SCRIPT_REVIEW_SOURCE_FAILURES[reason] };
}

/** The verified frozen review subject, under the same conditions as the stage sources. */
export const readScriptReviewSubject = Effect.fn('script-review.read-subject')(function* <Transaction>(
  reader: ScriptReviewSubjectReader<Transaction>,
  input: ScriptReviewStageInput,
): Effect.fn.Return<ScriptReviewSourceRead<ScriptReviewSubject>, unknown> {
  const opened = yield* portStep(() => reader.runTransaction((transaction) => (
    reader.persistence.readSubmissionReviewSubject(
      transaction,
      { submissionId: input.submissionId, expectedSnapshotHash: input.snapshotHash },
    )
  )));
  if (!opened.ok) return unread(input, opened.code, opened.cause);
  const read = yield* portStep(() => opened.value());
  if (!read.ok) return unread(input, read.code, read.cause);
  return coversVerifiedScripts(read.value.scripts, input) ? { ok: true, value: read.value } : unread(input, 'scripts_changed');
});

/**
 * The verified frozen source of exactly the scripts the precheck verified, in
 * their order, or the failure that keeps the stage from analysing: the source
 * cannot be read, no longer matches them, or a script replacement cannot be
 * evaluated against its original. Every stage reads its source here, never
 * from earlier step output.
 */
export function readScriptReviewStageSources<Transaction>(
  reader: ScriptReviewSubjectReader<Transaction>,
  input: ScriptReviewStageInput,
): Effect.Effect<ScriptReviewSourceRead<readonly ScriptReviewScriptSource[]>, unknown> {
  return Effect.map(readScriptReviewSubject(reader, input), (read) => (
    read.ok ? { ok: true, value: read.value.scripts.map(({ entryId, content }) => ({ entryId, content })) } : read
  ));
}
