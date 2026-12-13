import 'server-only';

import { eq } from 'drizzle-orm';

import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import { workshopScriptReviewDecisionEvidence as evidence } from '@daoyuan/database/workshop/schema';
import {
  scriptReviewDecisionRecordSchemaV1,
  type ScriptReviewDecisionRecord,
} from '@daoyuan/script-review/domain/decision-evidence';
import * as Effect from 'effect/Effect';
import { portStep, promiseFunction } from '@daoyuan/effect-kit/ports';

import type {
  InsertScriptReviewDecisionEvidenceRecord,
  ScriptReviewDecisionEvidencePersistence,
  ScriptReviewPersistenceResult,
} from './persistence';

type EvidenceRow = typeof evidence.$inferSelect;
type Result<Value> = Effect.fn.Return<ScriptReviewPersistenceResult<Value>, unknown>;

/** Projects a stored row, reporting one the record schema rejects as a data integrity failure. */
function projectRecord(row: EvidenceRow): ScriptReviewPersistenceResult<ScriptReviewDecisionRecord> {
  const record = scriptReviewDecisionRecordSchemaV1.safeParse({
    shown: row.shownKind === 'attempt'
      ? { kind: 'attempt', attemptId: row.shownAttemptId, status: row.shownStatus, report: row.shownReport }
      : { kind: row.shownKind },
    atDecision: row.atDecisionKind === 'attempt'
      ? { kind: 'attempt', attemptId: row.atDecisionAttemptId, status: row.atDecisionStatus }
      : { kind: row.atDecisionKind },
    recordedAt: row.recordedAt.toISOString(),
  });
  return record.success
    ? Object.freeze({ ok: true, value: Object.freeze(record.data) })
    : Object.freeze({ ok: false, code: 'data_integrity', cause: record.error });
}

const insertDecisionEvidence = Effect.fn('script-review.insert-decision-evidence')(function* (
  transaction: WorkshopDatabaseTransaction,
  record: InsertScriptReviewDecisionEvidenceRecord,
): Result<ScriptReviewDecisionRecord> {
  const { shown, atDecision } = record;
  const [inserted] = yield* portStep(() => transaction.insert(evidence).values({
    decisionId: record.decisionId,
    submissionId: record.submissionId,
    packageRecordId: record.packageRecordId,
    shownKind: shown.kind,
    ...(shown.kind === 'attempt'
      ? { shownAttemptId: shown.attemptId, shownStatus: shown.status, shownReport: shown.report }
      : {}),
    atDecisionKind: atDecision.kind,
    ...(atDecision.kind === 'attempt'
      ? { atDecisionAttemptId: atDecision.attemptId, atDecisionStatus: atDecision.status }
      : {}),
  }).returning());
  if (!inserted) return yield* Effect.fail(new Error('Script Review decision evidence insert returned no row'));
  return projectRecord(inserted);
});

const readSubmissionDecisionEvidence = Effect.fn('script-review.read-submission-decision-evidence')(function* (
  transaction: WorkshopDatabaseTransaction,
  submissionId: string,
): Result<ScriptReviewDecisionRecord | null> {
  const [row] = yield* portStep(() => transaction.select().from(evidence)
    .where(eq(evidence.submissionId, submissionId)));
  return row ? projectRecord(row) : Object.freeze({ ok: true, value: null });
});

export function createDrizzleScriptReviewDecisionEvidencePersistence():
ScriptReviewDecisionEvidencePersistence<WorkshopDatabaseTransaction> {
  return Object.freeze({
    insertDecisionEvidence: promiseFunction(insertDecisionEvidence),
    readSubmissionDecisionEvidence: promiseFunction(readSubmissionDecisionEvidence),
  });
}
