import 'server-only';

import type {
  ScriptReviewAttemptPersistence,
  ScriptReviewScriptSource,
  ScriptReviewSubject,
} from '@daoyuan/script-review/server/persistence';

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
export async function readScriptReviewStageSources<Transaction>(
  reader: ScriptReviewSourceReader<Transaction>,
  input: ScriptReviewStageInput,
): Promise<readonly ScriptReviewScriptSource[] | null> {
  const opened = await reader.runTransaction((transaction) => reader.persistence.readSubmissionScripts(
    transaction,
    { submissionId: input.submissionId, expectedSnapshotHash: input.snapshotHash },
  ));
  if (!opened.ok) return null;
  const read = await opened.value();
  return read.ok && coversVerifiedScripts(read.value, input) ? read.value : null;
}

/** The verified frozen review subject, under the same conditions as the stage sources. */
export async function readScriptReviewSubject<Transaction>(
  reader: ScriptReviewSubjectReader<Transaction>,
  input: ScriptReviewStageInput,
): Promise<ScriptReviewSubject | null> {
  const opened = await reader.runTransaction((transaction) => reader.persistence.readSubmissionReviewSubject(
    transaction,
    { submissionId: input.submissionId, expectedSnapshotHash: input.snapshotHash },
  ));
  if (!opened.ok) return null;
  const read = await opened.value();
  return read.ok && coversVerifiedScripts(read.value.scripts, input) ? read.value : null;
}
