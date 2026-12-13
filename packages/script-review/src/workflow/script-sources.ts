import 'server-only';

import type {
  ScriptReviewAttemptPersistence,
  ScriptReviewScriptSource,
  ScriptReviewSubject,
} from '@daoyuan/script-review/server/persistence';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

import type { ScriptReviewStageInput } from './stages';

type Reader<Transaction, Read extends keyof ScriptReviewAttemptPersistence<Transaction>> = Readonly<{
  persistence: Pick<ScriptReviewAttemptPersistence<Transaction>, Read>;
  runTransaction: <Result>(operation: (transaction: Transaction) => Promise<Result>) => Promise<Result>;
}>;

/** Reads a stage's verified frozen source through the attempt repositories. */
export type ScriptReviewSourceReader<Transaction> = Reader<Transaction, 'readSubmissionScripts'>;
/** Reads the Agent's verified frozen review subject through the attempt repositories. */
export type ScriptReviewSubjectReader<Transaction> = Reader<Transaction, 'readSubmissionReviewSubject'>;

/** Whether scripts are exactly the ones the precheck verified, in their order. */
function coversVerifiedScripts(
  scripts: readonly Readonly<{ entryId: string }>[],
  input: ScriptReviewStageInput,
): boolean {
  return scripts.length === input.scriptEntryIds.length
    && scripts.every(({ entryId }, index) => entryId === input.scriptEntryIds[index]);
}

/**
 * The verified frozen source of exactly the scripts the precheck verified, in
 * their order, or `null` when it cannot be read or no longer matches them.
 * Every stage reads its source here, never from earlier step output.
 */
export function readScriptReviewStageSources<Transaction>(
  reader: ScriptReviewSourceReader<Transaction>,
  input: ScriptReviewStageInput,
): Effect.Effect<readonly ScriptReviewScriptSource[] | null, unknown> {
  return Effect.gen(function* () {
    const opened = yield* portStep(() => reader.runTransaction((transaction) => reader.persistence.readSubmissionScripts(
      transaction,
      { submissionId: input.submissionId, expectedSnapshotHash: input.snapshotHash },
    )));
    if (!opened.ok) return null;
    const read = yield* portStep(() => opened.value());
    return read.ok && coversVerifiedScripts(read.value, input) ? read.value : null;
  }).pipe(Effect.withSpan('script-review.read-stage-sources'));
}

/** The verified frozen review subject, under the same conditions as the stage sources. */
export function readScriptReviewSubject<Transaction>(
  reader: ScriptReviewSubjectReader<Transaction>,
  input: ScriptReviewStageInput,
): Effect.Effect<ScriptReviewSubject | null, unknown> {
  return Effect.gen(function* () {
    const opened = yield* portStep(() => reader.runTransaction((transaction) => reader.persistence.readSubmissionReviewSubject(
      transaction,
      { submissionId: input.submissionId, expectedSnapshotHash: input.snapshotHash },
    )));
    if (!opened.ok) return null;
    const read = yield* portStep(() => opened.value());
    return read.ok && coversVerifiedScripts(read.value.scripts, input) ? read.value : null;
  }).pipe(Effect.withSpan('script-review.read-subject'));
}
