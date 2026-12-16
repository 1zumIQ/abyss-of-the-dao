import 'server-only';

import * as Effect from 'effect/Effect';

import type { WorkshopDatabaseExecutor } from '@daoyuan/database/workshop/contract';
import { inTransaction, onDatabase, portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type { WorkshopReplacementOriginalRequest } from '@daoyuan/rules/submission';
import { decodeValidationSnapshotWithLineage } from '@daoyuan/validation/server/canonical';
import { loadWorkshopSubmissionLineage } from '@daoyuan/validation/server/drizzle-submission-lineage';

import type { WorkshopSubmissionOriginalRequestsRead } from './adapters';

/** Submissions whose requests stay in memory; a frozen snapshot never changes, so any kept answer stays right. */
const KEPT_SUBMISSIONS = 32;

/**
 * Reads the originals a submission's frozen validation snapshot asks for, as
 * validation listed them from that snapshot's dependencies and trusted
 * catalog. A submission without a snapshot throws, which its readers treat as
 * unavailable.
 */
export function createWorkshopSubmissionOriginalRequestsReader(
  runDatabaseOperation: WorkshopDatabaseExecutor,
): WorkshopSubmissionOriginalRequestsRead {
  const kept = new Map<string, readonly WorkshopReplacementOriginalRequest[]>();
  const read = Effect.fn('workshop.replacement-originals.submission-requests')(function* (submissionId: string) {
    const known = kept.get(submissionId);
    if (known !== undefined) return known;
    const row = yield* onDatabase(runDatabaseOperation, (database) => inTransaction(database, (transaction) => (
      loadWorkshopSubmissionLineage(transaction, submissionId)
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
    // The ruleset is loaded only by submissions that read an original.
    const { workshopReplacementOriginalRequests } = yield* portStep(() => import('@daoyuan/rules/submission'));
    const requests = workshopReplacementOriginalRequests(snapshot);
    if (kept.size >= KEPT_SUBMISSIONS) kept.delete(kept.keys().next().value!);
    kept.set(submissionId, requests);
    return requests;
  });
  return (submissionId) => runPromise(read(submissionId));
}
