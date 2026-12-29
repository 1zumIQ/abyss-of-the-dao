import 'server-only';

import { eq, getTableColumns, sql } from 'drizzle-orm';

import type { WorkshopDatabaseExecutor, WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  workshopSubmissions,
  workshopValidationRuns,
  workshopValidationSnapshots,
} from '@daoyuan/database/workshop/schema';
import * as Effect from 'effect/Effect';
import { awaitPort, inTransaction, onDatabase, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { workshopEntryPatchTargetKey } from '@daoyuan/domain/entry-patch';
import type { WorkshopReplacementOriginalRequest } from '@daoyuan/rules/submission';
import { decodeValidationSnapshotWithLineage } from './canonical';

const snapshotSelection = {
  snapshotId: workshopValidationSnapshots.snapshotId,
  snapshotHash: workshopValidationSnapshots.snapshotHash,
  snapshotEnvelope: workshopValidationSnapshots.contentEnvelope,
  snapshotPayloadBytes: workshopValidationSnapshots.payloadBytes,
  snapshotPackageRecordId: workshopValidationSnapshots.packageRecordId,
  snapshotWorkItemId: workshopValidationSnapshots.workItemId,
  snapshotDraftId: workshopValidationSnapshots.draftId,
  snapshotRevision: workshopValidationSnapshots.revision,
  snapshotSourceDraftHash: workshopValidationSnapshots.sourceDraftHash,
};

// A maintenance rewrite changes the row version even when it preserves the frozen content hash.
export const submissionContentRowVersion = sql<string>`
  ${workshopValidationRuns.validationRunId}::text || ':' || ${workshopValidationRuns}.xmin::text
`;

const submissionLineageSelection = {
  contentRowVersion: submissionContentRowVersion,
  ...getTableColumns(workshopSubmissions),
  ...snapshotSelection,
  rulesetVersion: workshopValidationRuns.rulesetVersion,
  validationStatus: workshopValidationRuns.status,
  reportEnvelope: workshopValidationRuns.reportEnvelope,
  reportHash: workshopValidationRuns.reportHash,
  contentEnvelope: workshopValidationRuns.submissionCandidateEnvelope,
  payloadBytes: workshopValidationRuns.submissionPayloadBytes,
} as const;

const loadSubmissionSnapshot = Effect.fn('validation.load-submission-snapshot')(function* (
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
) {
  const [row] = yield* awaitPort(transaction.select(snapshotSelection).from(workshopSubmissions)
    .innerJoin(workshopValidationRuns, eq(workshopValidationRuns.validationRunId, workshopSubmissions.validationRunId))
    .innerJoin(workshopValidationSnapshots, eq(workshopValidationSnapshots.snapshotId, workshopValidationRuns.snapshotId))
    .where(eq(workshopSubmissions.submissionId, submissionId)));
  return row;
});

export const loadWorkshopSubmissionLineage = Effect.fn('validation.load-workshop-submission-lineage')(function* (
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
  lock = false,
) {
  const query = transaction.select(submissionLineageSelection)
    .from(workshopSubmissions)
    .innerJoin(
      workshopValidationRuns,
      eq(
        workshopValidationRuns.validationRunId,
        workshopSubmissions.validationRunId,
      ),
    )
    .innerJoin(
      workshopValidationSnapshots,
      eq(
        workshopValidationSnapshots.snapshotId,
        workshopValidationRuns.snapshotId,
      ),
    )
    .where(eq(workshopSubmissions.submissionId, submissionId));
  const rows = lock
    ? (yield* awaitPort(query.for('update', { of: workshopSubmissions })))
    : (yield* awaitPort(query));
  return rows[0];
});

export type WorkshopSubmissionLineage = NonNullable<
  Effect.Success<ReturnType<typeof loadWorkshopSubmissionLineage>>
>;

export type SubmissionOriginalRequestsRead = (
  submissionId: string,
) => Promise<ReadonlyMap<string, WorkshopReplacementOriginalRequest>>;

/** Submissions whose requests stay in memory; a frozen snapshot never changes, so any kept answer stays right. */
const KEPT_SUBMISSIONS = 32;

/**
 * Reads the originals a submission's frozen validation snapshot asks for, as
 * validation listed them from that snapshot's dependencies and trusted
 * catalog. A submission without a snapshot throws, which its readers treat as
 * unavailable.
 */
export function createSubmissionOriginalRequestsReader(
  runDatabaseOperation: WorkshopDatabaseExecutor,
): SubmissionOriginalRequestsRead {
  const kept = new Map<string, Awaited<ReturnType<SubmissionOriginalRequestsRead>>>();
  const read = Effect.fn('workshop.replacement-originals.submission-requests')(function* (submissionId: string) {
    const known = kept.get(submissionId);
    if (known !== undefined) return known;
    const row = yield* onDatabase(runDatabaseOperation, (database) => inTransaction(database, (transaction) => (
      loadSubmissionSnapshot(transaction, submissionId)
    )));
    if (row === undefined) return yield* Effect.fail(new Error('The submission has no validation snapshot'));
    const snapshot = decodeValidationSnapshotWithLineage(row.snapshotEnvelope, {
      snapshotHash: row.snapshotHash,
      payloadBytes: row.snapshotPayloadBytes,
      packageRecordId: row.snapshotPackageRecordId,
      workItemId: row.snapshotWorkItemId,
      draftId: row.snapshotDraftId,
      revision: row.snapshotRevision,
      sourceDraftHash: row.snapshotSourceDraftHash,
    }).envelope.data;
    // Load submission rules only when a review needs the original.
    const { workshopReplacementOriginalRequests } = yield* portStep(() => import('@daoyuan/rules/submission'));
    const requests = new Map(workshopReplacementOriginalRequests(snapshot).map(request => [
      workshopEntryPatchTargetKey(request.target), request,
    ]));
    if (kept.size >= KEPT_SUBMISSIONS) kept.delete(kept.keys().next().value!);
    kept.set(submissionId, requests);
    return requests;
  });
  return (submissionId) => runPromise(read(submissionId));
}
