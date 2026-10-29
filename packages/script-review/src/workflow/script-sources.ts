import 'server-only';

import type {
  ScriptReviewAttemptPersistence,
  ScriptReviewScriptSource,
} from '@daoyuan/script-review/server/persistence';

import type { ScriptReviewStageInput } from './stages';

/** Reads a stage's verified frozen source through the attempt repositories. */
export type ScriptReviewSourceReader<Transaction> = Readonly<{
  persistence: Pick<ScriptReviewAttemptPersistence<Transaction>, 'readSubmissionScripts'>;
  runTransaction: <Result>(operation: (transaction: Transaction) => Promise<Result>) => Promise<Result>;
}>;

/**
 * The verified frozen source of exactly the scripts the precheck verified, in
 * their order, or `null` when it cannot be read or no longer matches them.
 * Every stage reads its source here, never from earlier step output.
 */
export async function readScriptReviewStageSources<Transaction>(
  reader: ScriptReviewSourceReader<Transaction>,
  input: ScriptReviewStageInput,
): Promise<readonly ScriptReviewScriptSource[] | null> {
  const read = await reader.runTransaction((transaction) => reader.persistence.readSubmissionScripts(
    transaction,
    { submissionId: input.submissionId, expectedSnapshotHash: input.snapshotHash },
  ));
  if (!read.ok) return null;
  const scripts = read.value;
  return scripts.length === input.scriptEntryIds.length
    && scripts.every(({ entryId }, index) => entryId === input.scriptEntryIds[index])
    ? scripts
    : null;
}
