import 'server-only';

import type {
  ScriptReviewAttemptPersistence,
  ScriptReviewDeferredRead,
  ScriptReviewPersistenceFailureCode,
  ScriptReviewPersistenceResult,
  ScriptReviewScriptSource,
  ScriptReviewSubject,
} from '@daoyuan/script-review/server/persistence';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import {
  SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE,
  SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID,
  SCRIPT_REVIEW_SOURCE_UNAVAILABLE,
  type ScriptReviewStageFailure,
  type ScriptReviewStageInput,
} from './stages';

type Reader<Transaction, Read extends keyof ScriptReviewAttemptPersistence<Transaction>> = Readonly<{
  persistence: Pick<ScriptReviewAttemptPersistence<Transaction>, Read>;
  runTransaction: <Result>(operation: (transaction: Transaction) => Promise<Result>) => Promise<Result>;
}>;

/** Reads a stage's verified frozen source through the attempt repositories. */
export type ScriptReviewSourceReader<Transaction> = Reader<Transaction, 'readSubmissionScripts'>;
/** Reads the Agent's verified frozen review subject through the attempt repositories. */
export type ScriptReviewSubjectReader<Transaction> = Reader<Transaction, 'readSubmissionReviewSubject'>;

/** A stage's verified source, or the finite failure the stage returns without analysing anything. */
export type ScriptReviewSourceRead<Value> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{ ok: false; failure: ScriptReviewStageFailure }>;

/** Whether scripts are exactly the ones the precheck verified, in their order, replacements included. */
function coversVerifiedScripts(
  scripts: readonly Readonly<{ entryId: string }>[],
  input: ScriptReviewStageInput,
): boolean {
  return scripts.length === input.scriptEntryIds.length
    && scripts.every(({ entryId }, index) => entryId === input.scriptEntryIds[index]);
}

/** A script replacement that cannot be evaluated names its own reason; any other read failure is unverified source. */
function sourceFailure(code: ScriptReviewPersistenceFailureCode): ScriptReviewStageFailure {
  if (code === 'replacement_original_unavailable') return SCRIPT_REVIEW_REPLACEMENT_ORIGINAL_UNAVAILABLE;
  if (code === 'replacement_patch_invalid') return SCRIPT_REVIEW_REPLACEMENT_PATCH_INVALID;
  return SCRIPT_REVIEW_SOURCE_UNAVAILABLE;
}

function readCovered<Value>(
  open: () => Promise<ScriptReviewPersistenceResult<ScriptReviewDeferredRead<Value>>>,
  scriptsOf: (value: Value) => readonly Readonly<{ entryId: string }>[],
  input: ScriptReviewStageInput,
): Effect.Effect<ScriptReviewSourceRead<Value>, unknown> {
  return Effect.gen(function* (): Effect.fn.Return<ScriptReviewSourceRead<Value>, unknown> {
    const opened = yield* portStep(open);
    if (!opened.ok) return { ok: false, failure: sourceFailure(opened.code) };
    const read = yield* portStep(() => opened.value());
    if (!read.ok) return { ok: false, failure: sourceFailure(read.code) };
    return coversVerifiedScripts(scriptsOf(read.value), input)
      ? { ok: true, value: read.value }
      : { ok: false, failure: SCRIPT_REVIEW_SOURCE_UNAVAILABLE };
  });
}

/**
 * The verified frozen source of exactly the scripts the precheck verified, in
 * their order, or the failure that keeps the stage from analysing: the source
 * cannot be read, no longer matches them, or a script replacement cannot be
 * evaluated against its original. Every stage reads its source here, never
 * from earlier step output.
 */
export function readScriptReviewStageSources<Transaction>(
  reader: ScriptReviewSourceReader<Transaction>,
  input: ScriptReviewStageInput,
): Effect.Effect<ScriptReviewSourceRead<readonly ScriptReviewScriptSource[]>, unknown> {
  return readCovered<readonly ScriptReviewScriptSource[]>(
    () => reader.runTransaction((transaction) => reader.persistence.readSubmissionScripts(
      transaction,
      { submissionId: input.submissionId, expectedSnapshotHash: input.snapshotHash },
    )),
    (scripts) => scripts,
    input,
  ).pipe(Effect.withSpan('script-review.read-stage-sources'));
}

/** The verified frozen review subject, under the same conditions as the stage sources. */
export function readScriptReviewSubject<Transaction>(
  reader: ScriptReviewSubjectReader<Transaction>,
  input: ScriptReviewStageInput,
): Effect.Effect<ScriptReviewSourceRead<ScriptReviewSubject>, unknown> {
  return readCovered<ScriptReviewSubject>(
    () => reader.runTransaction((transaction) => reader.persistence.readSubmissionReviewSubject(
      transaction,
      { submissionId: input.submissionId, expectedSnapshotHash: input.snapshotHash },
    )),
    (subject) => subject.scripts,
    input,
  ).pipe(Effect.withSpan('script-review.read-subject'));
}
