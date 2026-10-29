import 'server-only';

import type {
  ScriptReviewAttemptReason,
  ScriptReviewAttemptStatus,
  ScriptReviewFailureDataV1,
} from '@daoyuan/script-review/domain/attempt';

export type ScriptReviewPersistenceFailureCode =
  | 'not_found'
  | 'snapshot_mismatch'
  | 'state_conflict'
  | 'data_integrity';

export type ScriptReviewPersistenceResult<Value> =
  | Readonly<{ ok: true; value: Value }>
  | Readonly<{ ok: false; code: ScriptReviewPersistenceFailureCode; cause?: unknown }>;

/** Exact private R2 object holding one attempt's formal report body. */
export type ScriptReviewReportDescriptor = Readonly<{
  pathname: string;
  sha256: string;
  byteLength: number;
  etag: string;
}>;

export type ScriptReviewAttempt = Readonly<{
  attemptId: string;
  submissionId: string;
  packageRecordId: string;
  snapshotHash: string;
  reason: ScriptReviewAttemptReason;
  status: ScriptReviewAttemptStatus;
  reviewConfigurationId: string;
  agentBypassThreshold: number;
  report: ScriptReviewReportDescriptor | null;
  failure: ScriptReviewFailureDataV1 | null;
  createdAt: string;
  startedAt: string | null;
  settledAt: string | null;
}>;

/** Configuration is fixed per attempt; operator changes apply only to new attempts. */
export type AdmitScriptReviewAttemptRecord = Readonly<{
  attemptId: string;
  submissionId: string;
  expectedSnapshotHash: string;
  reviewConfigurationId: string;
  agentBypassThreshold: number;
}>;

export type AdmitScriptReviewAttemptResult = Readonly<{
  changed: boolean;
  attempt: ScriptReviewAttempt;
}>;

export type SettleScriptReviewAttemptRecord =
  | Readonly<{
      attemptId: string;
      status: 'completed';
      report: ScriptReviewReportDescriptor;
    }>
  | Readonly<{
      attemptId: string;
      status: 'failed';
      failure: ScriptReviewFailureDataV1;
      /** Present when partial evidence was saved; absent when the report itself failed. */
      report: ScriptReviewReportDescriptor | null;
    }>;

/**
 * Attempt repositories run inside the caller's transaction. Admission and
 * settlement replays with the same facts succeed without changes.
 */
export type ScriptReviewAttemptPersistence<Transaction> = Readonly<{
  /** Whether the verified frozen content of the submitted snapshot has script entries. */
  readSubmissionContainsScripts: (
    transaction: Transaction,
    snapshot: Pick<AdmitScriptReviewAttemptRecord, 'submissionId' | 'expectedSnapshotHash'>,
  ) => Promise<ScriptReviewPersistenceResult<boolean>>;
  admitInitialAttempt: (
    transaction: Transaction,
    record: AdmitScriptReviewAttemptRecord,
  ) => Promise<ScriptReviewPersistenceResult<AdmitScriptReviewAttemptResult>>;
  /** A retry follows only settled failures; a completed analysis is never rerun. */
  admitRetryAttempt: (
    transaction: Transaction,
    record: AdmitScriptReviewAttemptRecord,
  ) => Promise<ScriptReviewPersistenceResult<AdmitScriptReviewAttemptResult>>;
  startAttempt: (
    transaction: Transaction,
    attemptId: string,
  ) => Promise<ScriptReviewPersistenceResult<ScriptReviewAttempt>>;
  settleAttempt: (
    transaction: Transaction,
    record: SettleScriptReviewAttemptRecord,
  ) => Promise<ScriptReviewPersistenceResult<ScriptReviewAttempt>>;
  readAttempt: (
    transaction: Transaction,
    attemptId: string,
  ) => Promise<ScriptReviewPersistenceResult<ScriptReviewAttempt>>;
  listSubmissionAttempts: (
    transaction: Transaction,
    submissionId: string,
  ) => Promise<ScriptReviewPersistenceResult<readonly ScriptReviewAttempt[]>>;
}>;
